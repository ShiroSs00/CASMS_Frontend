import { useEffect, useRef, useState, type FormEvent } from 'react'
import { useNavigate, useSearchParams } from 'react-router'
import {
  Badge,
  Button,
  CleanCoreDateInput,
  DataTable,
  Empty,
  Field,
  ListFooter,
  Loading,
  Modal,
  Notice,
  PageHeader,
  Panel,
  Tabs,
} from '@/shared/ui'
import { createIdempotencyAttempt } from '@/shared/api/clean-core-client'
import { CleanCoreApiError } from '@/shared/api/clean-core-errors'
import { isIncompleteOrInvalidDateSentinel, isValidIsoDateString } from '@/shared/lib/clean-core-date-input'
import {
  addSettlementAdjustment,
  finalizeSettlement,
  generateCruiseSettlements,
  getCruiseSettlementReadiness,
  getFinanceSettlement,
  getSupplierStatement,
  listBankTransactions,
  listCompletedCruisesForSettlement,
  listCruiseCostHistory,
  listFinanceCosts,
  listFinanceCruiseLookup,
  listFinanceSettlements,
  listSupplierPayables,
  recordSettlementPayment,
  returnCruiseCost,
  verifyCruiseCost,
  type BankTransactionView,
  type CompletedFinanceCruiseOption,
  type FinanceCostHistoryItem,
  type FinanceCostVerificationView,
  type SettlementReadinessView,
  type SupplierPayablesPage,
  type SupplierSettlementView,
  type SupplierStatementView,
} from './finance-ops-api'
import {
  canEditOrFinalizeSettlement,
  canRecordSettlementPayment,
  createEmptyKeyedFinanceResource,
  formatCostHistoryActionVi,
  formatCostStatusVi,
  formatCostTypeVi,
  formatDueDateStatusVi,
  formatFinanceDateTimeVi,
  formatIsoDateVn,
  formatReadinessIssueVi,
  formatSettlementLineDescriptionVi,
  formatSettlementStatusVi,
  isDefinitiveNonCreatedFinanceError,
  markKeyedFinanceError,
  markKeyedFinanceMutationPendingRefresh,
  markKeyedFinanceSuccess,
  parseSignedIntegerVnd,
  resolveKeyedFinanceView,
  todayIctIsoDate,
  validateSettlementFinalizeDueDate,
  validateSettlementPaymentInput,
  type KeyedFinanceResource,
} from './finance-ops-logic'
import {
  formatObligationStatusLabel,
  formatSettlementTypeLabel,
  obligationStatusTone,
} from '@/shared/lib/clean-core-obligations'
import styles from './FinanceWorkspace.module.css'

type FinanceOpsTab = 'costs' | 'settlements' | 'payables' | 'bank'

function formatVnd(amount: number | null | undefined): string {
  if (amount === null || amount === undefined || !Number.isFinite(amount)) return '—'
  return `${Math.round(amount).toLocaleString('vi-VN')}\u00A0₫`
}

const formatVnDateTime = formatFinanceDateTimeVi

function formatLocalDateVn(localDate: string | null | undefined): string {
  if (!localDate) return '—'
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(localDate.trim())
  if (!m) return localDate
  return `${m[3]}/${m[2]}/${m[1]}`
}

function formatReadinessWarningVi(raw: string): string {
  const code = raw.trim().toUpperCase()
  if (code === 'NO_SUPPLIER_OBLIGATIONS') {
    return 'Chuyến này không phát sinh khoản phải trả cho đối tác cung ứng nào.'
  }
  return code === raw && raw.includes('_') ? 'Lưu ý kiểm tra số liệu trước khi lập phiếu quyết toán.' : raw
}

function FinanceListPager({
  total,
  page,
  pageSize,
  itemLabel,
  onPageChange,
}: {
  total: number
  page: number
  pageSize: number
  itemLabel: string
  onPageChange: (nextPage: number) => void
}) {
  const totalPages = Math.max(1, Math.ceil(total / pageSize))
  const safePage = Math.min(Math.max(0, page), totalPages - 1)
  const start = total === 0 ? 0 : safePage * pageSize + 1
  const end = Math.min(total, (safePage + 1) * pageSize)
  return (
    <ListFooter
      summary={`Hiển thị ${start}–${end} / ${total} ${itemLabel} (Trang ${safePage + 1}/${totalPages})`}
    >
      <Button
        type="button"
        tone="secondary"
        size="compact"
        autoWidth
        disabled={safePage <= 0}
        onClick={() => onPageChange(safePage - 1)}
      >
        Trang trước
      </Button>
      <Button
        type="button"
        tone="secondary"
        size="compact"
        autoWidth
        disabled={safePage + 1 >= totalPages}
        onClick={() => onPageChange(safePage + 1)}
      >
        Trang sau
      </Button>
    </ListFooter>
  )
}

function parseFinanceOpsSearchParams(params: URLSearchParams): { tab: FinanceOpsTab; cruiseId: string; cruiseCode: string } {
  const rawTab = (params.get('tab') ?? '').trim().toLowerCase()
  const tab: FinanceOpsTab =
    rawTab === 'costs' || rawTab === 'settlements' || rawTab === 'payables' || rawTab === 'bank'
      ? rawTab
      : 'costs'
  return {
    tab,
    cruiseId: (params.get('cruiseId') ?? '').trim(),
    cruiseCode: (params.get('cruiseCode') ?? '').trim(),
  }
}

export function FinanceOperationsPage({ accountScopeKey = 'anon' }: { accountScopeKey?: string } = {}) {
  const navigate = useNavigate()
  const [searchParams, setSearchParams] = useSearchParams()
  const urlQueryKey = searchParams.toString()
  const initialQuery = parseFinanceOpsSearchParams(searchParams)
  const [syncedQueryKey, setSyncedQueryKey] = useState(urlQueryKey)
  const [syncedAccountScopeKey, setSyncedAccountScopeKey] = useState(accountScopeKey)
  const [tab, setTab] = useState<FinanceOpsTab>(initialQuery.tab)
  const [focusCruiseId, setFocusCruiseId] = useState(initialQuery.cruiseId)
  const [focusCruiseCode, setFocusCruiseCode] = useState(initialQuery.cruiseCode)
  const [reloadTick, setReloadTick] = useState(0)
  const [feedback, setFeedback] = useState<string | null>(null)

  // Supplementary non-blocking lookups for cruise code & supplier name context
  const [cruiseCodeById, setCruiseCodeById] = useState<ReadonlyMap<string, string>>(() => new Map())
  const [supplierNameById, setSupplierNameById] = useState<ReadonlyMap<string, string>>(() => new Map())

  // Costs queue state (keyed by accountScopeKey + query)
  const [costStatusFilter, setCostStatusFilter] = useState('SUBMITTED')
  const [costGroupFilter, setCostGroupFilter] = useState<'' | 'MANAGEMENT' | 'OPERATION'>('')
  const [costQuery, setCostQuery] = useState('')
  const [costsResource, setCostsResource] = useState<KeyedFinanceResource<readonly FinanceCostVerificationView[]>>(
    () => createEmptyKeyedFinanceResource(accountScopeKey),
  )
  const [costActionTarget, setCostActionTarget] = useState<{ cost: FinanceCostVerificationView; action: 'verify' | 'return' } | null>(null)
  const [costActionText, setCostActionText] = useState('')
  const [costHistoryTarget, setCostHistoryTarget] = useState<FinanceCostVerificationView | null>(null)
  const [costHistoryTick, setCostHistoryTick] = useState(0)
  const [costHistoryState, setCostHistoryState] = useState<{
    key: string
    items: readonly FinanceCostHistoryItem[]
    error: string | null
  }>({ key: '', items: [], error: null })
  const costHistoryReqKey = costHistoryTarget ? `${costHistoryTarget.cruiseId}|${costHistoryTarget.id}|${costHistoryTick}` : ''
  const costHistoryLoading = Boolean(costHistoryReqKey) && costHistoryState.key !== costHistoryReqKey
  const costHistory = costHistoryState.key === costHistoryReqKey ? costHistoryState.items : []
  const costHistoryError = costHistoryState.key === costHistoryReqKey ? costHistoryState.error : null

  // Settlements state (keyed by accountScopeKey + query)
  const [settlementStatusFilter, setSettlementStatusFilter] = useState('')
  const [settlementQuery, setSettlementQuery] = useState('')
  const [settlementsResource, setSettlementsResource] = useState<KeyedFinanceResource<readonly SupplierSettlementView[]>>(
    () => createEmptyKeyedFinanceResource(accountScopeKey),
  )
  const [generateOpen, setGenerateOpen] = useState(false)
  const [generateOpenTick, setGenerateOpenTick] = useState(0)
  const [completedCruisesSettledTick, setCompletedCruisesSettledTick] = useState(0)
  const [completedCruises, setCompletedCruises] = useState<readonly CompletedFinanceCruiseOption[]>([])
  const [completedCruisesError, setCompletedCruisesError] = useState<string | null>(null)
  const [manualCruiseEntry, setManualCruiseEntry] = useState(false)
  const [genCruiseId, setGenCruiseId] = useState(initialQuery.cruiseId)
  const [readinessReq, setReadinessReq] = useState<{ cruiseId: string; tick: number } | null>(null)
  const [readinessState, setReadinessState] = useState<{
    key: string
    data: SettlementReadinessView | null
    error: string | null
  }>({ key: '', data: null, error: null })
  const readinessReqKey = readinessReq ? `${readinessReq.cruiseId}|${readinessReq.tick}` : ''
  const readinessLoading = Boolean(readinessReqKey) && readinessState.key !== readinessReqKey
  const genReadiness = readinessReqKey && readinessState.key === readinessReqKey ? readinessState.data : null
  const readinessError = readinessReqKey && readinessState.key === readinessReqKey ? readinessState.error : null

  const [settlementDetailReq, setSettlementDetailReq] = useState<{ id: string; tick: number } | null>(null)
  const [settlementDetailState, setSettlementDetailState] = useState<{ key: string; error: string | null }>({ key: '', error: null })
  const settlementDetailReqKey = settlementDetailReq ? `${settlementDetailReq.id}|${settlementDetailReq.tick}` : ''
  const settlementDetailLoading = Boolean(settlementDetailReqKey) && settlementDetailState.key !== settlementDetailReqKey
  const settlementDetailError = settlementDetailReqKey && settlementDetailState.key === settlementDetailReqKey ? settlementDetailState.error : null
  const [selectedSettlement, setSelectedSettlement] = useState<SupplierSettlementView | null>(null)
  const [confirmFinalizeOpen, setConfirmFinalizeOpen] = useState(false)
  const [finalizeDueDate, setFinalizeDueDate] = useState('')
  const [finalizeDueDateError, setFinalizeDueDateError] = useState<string | null>(null)
  const [payAmount, setPayAmount] = useState('')
  const [payDate, setPayDate] = useState('')
  const [payRef, setPayRef] = useState('')
  const [payNote, setPayNote] = useState('')
  const [adjAmount, setAdjAmount] = useState('')
  const [adjReason, setAdjReason] = useState('')
  const paymentAttemptRef = useRef(createIdempotencyAttempt())

  useEffect(() => {
    if (!costHistoryTarget || !costHistoryReqKey) return
    const controller = new AbortController()
    listCruiseCostHistory({ cruiseId: costHistoryTarget.cruiseId, costId: costHistoryTarget.id, signal: controller.signal })
      .then(items => {
        if (!controller.signal.aborted) {
          setCostHistoryState({ key: costHistoryReqKey, items, error: null })
        }
      })
      .catch(err => {
        if (controller.signal.aborted || (err instanceof CleanCoreApiError && err.kind === 'abort')) return
        setCostHistoryState({
          key: costHistoryReqKey,
          items: [],
          error: err instanceof CleanCoreApiError ? err.message : 'Không thể tải lịch sử duyệt khoản chi phí.',
        })
      })
    return () => controller.abort()
  }, [costHistoryTarget, costHistoryReqKey])

  useEffect(() => {
    if (!readinessReq || !readinessReqKey) return
    const controller = new AbortController()
    getCruiseSettlementReadiness({ cruiseId: readinessReq.cruiseId, signal: controller.signal })
      .then(res => {
        if (!controller.signal.aborted) {
          setReadinessState({ key: readinessReqKey, data: res, error: null })
        }
      })
      .catch(err => {
        if (controller.signal.aborted || (err instanceof CleanCoreApiError && err.kind === 'abort')) return
        setReadinessState({
          key: readinessReqKey,
          data: null,
          error: err instanceof CleanCoreApiError ? err.message : 'Không thể kiểm tra điều kiện quyết toán cho chuyến này.',
        })
      })
    return () => controller.abort()
  }, [readinessReq, readinessReqKey])

  useEffect(() => {
    if (!settlementDetailReq || !settlementDetailReqKey) return
    const controller = new AbortController()
    getFinanceSettlement({ settlementId: settlementDetailReq.id, signal: controller.signal })
      .then(detail => {
        if (!controller.signal.aborted) {
          setSelectedSettlement(detail)
          setSettlementDetailState({ key: settlementDetailReqKey, error: null })
        }
      })
      .catch(err => {
        if (controller.signal.aborted || (err instanceof CleanCoreApiError && err.kind === 'abort')) return
        setSettlementDetailState({
          key: settlementDetailReqKey,
          error: err instanceof CleanCoreApiError ? err.message : 'Không thể tải chi tiết phiếu quyết toán.',
        })
      })
    return () => controller.abort()
  }, [settlementDetailReq, settlementDetailReqKey])

  useEffect(() => {
    paymentAttemptRef.current.reset()
  }, [selectedSettlement?.id, selectedSettlement?.revision])

  // Supplier payables state (debounced search + server-side pagination + kind filter, keyed by accountScopeKey + query)
  const [payablesQuery, setPayablesQuery] = useState('')
  const [debouncedPayablesQuery, setDebouncedPayablesQuery] = useState('')
  const [payablesKindFilter, setPayablesKindFilter] = useState<'' | 'SERVICE_ACTIVITY' | 'CREW'>('')
  const [payablesResource, setPayablesResource] = useState<KeyedFinanceResource<SupplierPayablesPage>>(
    () => createEmptyKeyedFinanceResource(accountScopeKey),
  )
  const [statementSupplierId, setStatementSupplierId] = useState<string | null>(null)
  const [statementFrom, setStatementFrom] = useState('')
  const [statementTo, setStatementTo] = useState('')
  const [statementReq, setStatementReq] = useState<{
    supplierId: string
    from?: string
    to?: string
    tick: number
  } | null>(null)
  const [statementState, setStatementState] = useState<{
    key: string
    data: SupplierStatementView | null
    error: string | null
  }>({ key: '', data: null, error: null })
  const [statementValidationError, setStatementValidationError] = useState<string | null>(null)
  const statementReqKey = statementReq
    ? `${statementReq.supplierId}|${statementReq.from ?? ''}|${statementReq.to ?? ''}|${statementReq.tick}`
    : ''
  const statementLoading = Boolean(statementReqKey) && statementState.key !== statementReqKey
  const statementTarget = statementReqKey && statementState.key === statementReqKey ? statementState.data : null
  const statementError = statementValidationError ?? (statementReqKey && statementState.key === statementReqKey ? statementState.error : null)

  useEffect(() => {
    if (!statementReq || !statementReqKey) return
    const controller = new AbortController()
    getSupplierStatement({
      supplierId: statementReq.supplierId,
      from: statementReq.from || undefined,
      to: statementReq.to || undefined,
      signal: controller.signal,
    })
      .then(stmt => {
        if (!controller.signal.aborted) {
          setStatementState({ key: statementReqKey, data: stmt, error: null })
        }
      })
      .catch(err => {
        if (controller.signal.aborted || (err instanceof CleanCoreApiError && err.kind === 'abort')) return
        setStatementState({
          key: statementReqKey,
          data: null,
          error: err instanceof CleanCoreApiError ? err.message : 'Không thể tải sao kê tài chính đối tác.',
        })
      })
    return () => controller.abort()
  }, [statementReq, statementReqKey])

  // Bank transactions state (debounced search + validated date range, keyed by accountScopeKey + query)
  const [bankFrom, setBankFrom] = useState('')
  const [bankTo, setBankTo] = useState('')
  const [bankQuery, setBankQuery] = useState('')
  const [debouncedBankQuery, setDebouncedBankQuery] = useState('')
  const [bankResource, setBankResource] = useState<KeyedFinanceResource<readonly BankTransactionView[]>>(
    () => createEmptyKeyedFinanceResource(accountScopeKey),
  )

  // Pagination per tab (compact 10 rows/page; server-side for Payables)
  const [costsPage, setCostsPage] = useState(0)
  const [settlementsPage, setSettlementsPage] = useState(0)
  const [payablesPageIdx, setPayablesPageIdx] = useState(0)
  const [bankPage, setBankPage] = useState(0)
  const FIN_PAGE_SIZE = 10

  // Sync URL query params reactively when deep-linked into Finance Operations
  if (syncedQueryKey !== urlQueryKey) {
    setSyncedQueryKey(urlQueryKey)
    const parsed = parseFinanceOpsSearchParams(searchParams)
    setTab(parsed.tab)
    setFocusCruiseId(parsed.cruiseId)
    setFocusCruiseCode(parsed.cruiseCode)
    setGenCruiseId(parsed.cruiseId)
    setCostsPage(0)
    setSettlementsPage(0)
    setBankPage(0)
  }

  useEffect(() => {
    const trimmed = payablesQuery.trim()
    if (trimmed === debouncedPayablesQuery) return
    const timer = window.setTimeout(() => {
      setDebouncedPayablesQuery(trimmed)
      setPayablesPageIdx(0)
    }, 300)
    return () => window.clearTimeout(timer)
  }, [payablesQuery, debouncedPayablesQuery])

  useEffect(() => {
    const trimmed = bankQuery.trim()
    if (trimmed === debouncedBankQuery) return
    const timer = window.setTimeout(() => {
      setDebouncedBankQuery(trimmed)
      setBankPage(0)
    }, 300)
    return () => window.clearTimeout(timer)
  }, [bankQuery, debouncedBankQuery])

  const bankFromInvalid = isIncompleteOrInvalidDateSentinel(bankFrom)
  const bankToInvalid = isIncompleteOrInvalidDateSentinel(bankTo)
  const validBankFrom = isValidIsoDateString(bankFrom) ? bankFrom : ''
  const validBankTo = isValidIsoDateString(bankTo) ? bankTo : ''
  const bankDateOrderError = Boolean(validBankFrom && validBankTo && validBankFrom > validBankTo)
  const bankDatesBlocked = bankFromInvalid || bankToInvalid || bankDateOrderError

  // Reset all keyed finance state immediately on account/role switch (F01 / ADM-02)
  if (syncedAccountScopeKey !== accountScopeKey) {
    setSyncedAccountScopeKey(accountScopeKey)
    setCostsResource(createEmptyKeyedFinanceResource(accountScopeKey))
    setSettlementsResource(createEmptyKeyedFinanceResource(accountScopeKey))
    setPayablesResource(createEmptyKeyedFinanceResource(accountScopeKey))
    setBankResource(createEmptyKeyedFinanceResource(accountScopeKey))
    setCruiseCodeById(new Map())
    setSupplierNameById(new Map())
    setSelectedSettlement(null)
    setSettlementDetailReq(null)
    setCostActionTarget(null)
    setCostHistoryTarget(null)
    setStatementReq(null)
    setStatementSupplierId(null)
    setFeedback(null)
  }

  const [busy, setBusy] = useState(false)
  const [modalError, setModalError] = useState<string | null>(null)
  const [modalConflict, setModalConflict] = useState(false)

  const costsQueryKey = `costs|${focusCruiseId}|${costStatusFilter}`
  const costsLoadKey = `${accountScopeKey}|${costsQueryKey}|${reloadTick}`
  const costsQuerySummary = [
    focusCruiseId ? `Chuyến ${focusCruiseCode || focusCruiseId}` : 'Tất cả chuyến',
    costStatusFilter ? `Trạng thái: ${formatCostStatusVi(costStatusFilter).label}` : 'Tất cả trạng thái',
  ].join(' · ')

  const settlementsQueryKey = `settlements|${focusCruiseId}|${settlementStatusFilter}`
  const settlementsLoadKey = `${accountScopeKey}|${settlementsQueryKey}|${reloadTick}`
  const settlementsQuerySummary = [
    focusCruiseId ? `Chuyến ${focusCruiseCode || focusCruiseId}` : 'Tất cả chuyến',
    settlementStatusFilter ? `Trạng thái: ${formatSettlementStatusVi(settlementStatusFilter).label}` : 'Tất cả trạng thái',
  ].join(' · ')

  const payablesQueryKey = `payables|${debouncedPayablesQuery}|${payablesKindFilter}|${payablesPageIdx}`
  const payablesLoadKey = `${accountScopeKey}|${payablesQueryKey}|${reloadTick}`
  const payablesQuerySummary = [
    debouncedPayablesQuery ? `Từ khóa: "${debouncedPayablesQuery}"` : 'Tất cả đối tác',
    payablesKindFilter === 'CREW'
      ? 'Nhóm: Đội nhân sự'
      : payablesKindFilter === 'SERVICE_ACTIVITY'
        ? 'Nhóm: Dịch vụ & hoạt động'
        : 'Tất cả nhóm',
    `Trang ${payablesPageIdx + 1}`,
  ].join(' · ')

  const bankQueryKey = `bank|${focusCruiseId}|${validBankFrom}|${validBankTo}|${debouncedBankQuery}`
  const bankLoadKey = `${accountScopeKey}|${bankQueryKey}|${reloadTick}`
  const bankQuerySummary = [
    focusCruiseId ? `Chuyến ${focusCruiseCode || focusCruiseId}` : 'Tất cả chuyến',
    validBankFrom || validBankTo ? `Ngày: ${validBankFrom ? formatIsoDateVn(validBankFrom) : '…'} → ${validBankTo ? formatIsoDateVn(validBankTo) : '…'}` : 'Mọi thời điểm',
    debouncedBankQuery ? `Tham chiếu: "${debouncedBankQuery}"` : null,
  ].filter(Boolean).join(' · ')

  const costsView = resolveKeyedFinanceView(costsResource, {
    active: tab === 'costs',
    scopeKey: accountScopeKey,
    queryKey: costsQueryKey,
    loadKey: costsLoadKey,
  })
  const settlementsView = resolveKeyedFinanceView(settlementsResource, {
    active: tab === 'settlements',
    scopeKey: accountScopeKey,
    queryKey: settlementsQueryKey,
    loadKey: settlementsLoadKey,
  })
  const payablesView = resolveKeyedFinanceView(payablesResource, {
    active: tab === 'payables',
    scopeKey: accountScopeKey,
    queryKey: payablesQueryKey,
    loadKey: payablesLoadKey,
  })
  const bankView = resolveKeyedFinanceView(bankResource, {
    active: tab === 'bank',
    blocked: bankDatesBlocked,
    scopeKey: accountScopeKey,
    queryKey: bankQueryKey,
    loadKey: bankLoadKey,
  })

  const activeTabView =
    tab === 'costs'
      ? costsView
      : tab === 'settlements'
        ? settlementsView
        : tab === 'payables'
          ? payablesView
          : bankView
  const error = activeTabView.error ?? settlementDetailError
  const costs = costsView.data ?? []
  const settlements = settlementsView.data ?? []
  const payablesPage = payablesView.data
  const bankTxns = bankView.data ?? []
  const costsLoading = costsView.loading
  const settlementsLoading = settlementsView.loading
  const payablesLoading = payablesView.loading
  const bankLoading = bankView.loading

  // Load supplementary cruise codes & supplier names (never blocks main tables)
  useEffect(() => {
    const controller = new AbortController()
    listFinanceCruiseLookup({ signal: controller.signal })
      .then(map => {
        if (!controller.signal.aborted) setCruiseCodeById(map)
      })
      .catch(() => {})
    listSupplierPayables({ page: 0, size: 100, signal: controller.signal })
      .then(res => {
        if (controller.signal.aborted) return
        setSupplierNameById(new Map(res.items.map(r => [r.supplierId, r.supplierName])))
      })
      .catch(() => {})
    return () => controller.abort()
  }, [accountScopeKey, reloadTick])

  useEffect(() => {
    const controller = new AbortController()
    if (tab === 'costs') {
      listFinanceCosts({
        cruiseId: focusCruiseId || undefined,
        verificationStatus: costStatusFilter || undefined,
        signal: controller.signal,
      })
        .then(items => {
          if (!controller.signal.aborted) {
            setCostsResource(prev => markKeyedFinanceSuccess(prev, {
              scopeKey: accountScopeKey,
              queryKey: costsQueryKey,
              loadKey: costsLoadKey,
              querySummary: costsQuerySummary,
              data: items,
            }))
          }
        })
        .catch(err => {
          if (controller.signal.aborted || (err instanceof CleanCoreApiError && err.kind === 'abort')) return
          setCostsResource(prev => markKeyedFinanceError(prev, {
            scopeKey: accountScopeKey,
            queryKey: costsQueryKey,
            loadKey: costsLoadKey,
            message: err instanceof CleanCoreApiError ? err.message : 'Không thể tải danh sách chi phí cần xác minh.',
          }))
        })
    } else if (tab === 'settlements') {
      listFinanceSettlements({
        cruiseId: focusCruiseId || undefined,
        status: settlementStatusFilter || undefined,
        signal: controller.signal,
      })
        .then(items => {
          if (!controller.signal.aborted) {
            setSettlementsResource(prev => markKeyedFinanceSuccess(prev, {
              scopeKey: accountScopeKey,
              queryKey: settlementsQueryKey,
              loadKey: settlementsLoadKey,
              querySummary: settlementsQuerySummary,
              data: items,
            }))
          }
        })
        .catch(err => {
          if (controller.signal.aborted || (err instanceof CleanCoreApiError && err.kind === 'abort')) return
          setSettlementsResource(prev => markKeyedFinanceError(prev, {
            scopeKey: accountScopeKey,
            queryKey: settlementsQueryKey,
            loadKey: settlementsLoadKey,
            message: err instanceof CleanCoreApiError ? err.message : 'Không thể tải danh sách phiếu quyết toán đối tác.',
          }))
        })
    } else if (tab === 'payables') {
      listSupplierPayables({
        q: debouncedPayablesQuery || undefined,
        supplierKind: payablesKindFilter || undefined,
        page: payablesPageIdx,
        size: FIN_PAGE_SIZE,
        signal: controller.signal,
      })
        .then(res => {
          if (!controller.signal.aborted) {
            setPayablesResource(prev => markKeyedFinanceSuccess(prev, {
              scopeKey: accountScopeKey,
              queryKey: payablesQueryKey,
              loadKey: payablesLoadKey,
              querySummary: payablesQuerySummary,
              data: res,
            }))
            setSupplierNameById(prev => {
              const next = new Map(prev)
              for (const row of res.items) next.set(row.supplierId, row.supplierName)
              return next
            })
          }
        })
        .catch(err => {
          if (controller.signal.aborted || (err instanceof CleanCoreApiError && err.kind === 'abort')) return
          setPayablesResource(prev => markKeyedFinanceError(prev, {
            scopeKey: accountScopeKey,
            queryKey: payablesQueryKey,
            loadKey: payablesLoadKey,
            message: err instanceof CleanCoreApiError ? err.message : 'Không thể tải bảng tổng hợp công nợ đối tác.',
          }))
        })
    } else if (tab === 'bank') {
      if (bankDatesBlocked) return () => controller.abort()
      listBankTransactions({
        from: validBankFrom || undefined,
        to: validBankTo || undefined,
        cruiseId: focusCruiseId || undefined,
        q: debouncedBankQuery || undefined,
        signal: controller.signal,
      })
        .then(items => {
          if (!controller.signal.aborted) {
            setBankResource(prev => markKeyedFinanceSuccess(prev, {
              scopeKey: accountScopeKey,
              queryKey: bankQueryKey,
              loadKey: bankLoadKey,
              querySummary: bankQuerySummary,
              data: items,
            }))
          }
        })
        .catch(err => {
          if (controller.signal.aborted || (err instanceof CleanCoreApiError && err.kind === 'abort')) return
          setBankResource(prev => markKeyedFinanceError(prev, {
            scopeKey: accountScopeKey,
            queryKey: bankQueryKey,
            loadKey: bankLoadKey,
            message: err instanceof CleanCoreApiError ? err.message : 'Không thể tải sổ giao dịch ngân hàng.',
          }))
        })
    }
    return () => controller.abort()
  }, [
    tab,
    accountScopeKey,
    focusCruiseId,
    costStatusFilter,
    settlementStatusFilter,
    debouncedPayablesQuery,
    payablesKindFilter,
    payablesPageIdx,
    validBankFrom,
    validBankTo,
    bankDatesBlocked,
    debouncedBankQuery,
    reloadTick,
    costsQueryKey,
    costsLoadKey,
    costsQuerySummary,
    settlementsQueryKey,
    settlementsLoadKey,
    settlementsQuerySummary,
    payablesQueryKey,
    payablesLoadKey,
    payablesQuerySummary,
    bankQueryKey,
    bankLoadKey,
    bankQuerySummary,
  ])

  function closeCostHistoryModal() {
    setCostHistoryTarget(null)
  }

  function handleOpenCostHistory(cost: FinanceCostVerificationView) {
    setCostHistoryTarget(cost)
    setCostHistoryTick(t => t + 1)
  }

  async function handleSubmitCostAction(e: FormEvent) {
    e.preventDefault()
    if (!costActionTarget || busy) return
    const { cost, action } = costActionTarget
    if (action === 'return' && !costActionText.trim()) {
      setModalError('Vui lòng nhập lý do trả lại khoản chi phí.')
      return
    }
    setBusy(true)
    setModalError(null)
    setModalConflict(false)
    try {
      const descVi = formatSettlementLineDescriptionVi(cost.description)
      if (action === 'verify') {
        await verifyCruiseCost({ cruiseId: cost.cruiseId, costId: cost.id, revision: cost.revision, note: costActionText })
        const note = `Đã xác minh chi phí thực tế cho "${descVi}".`
        setFeedback(note)
        setCostsResource(prev => markKeyedFinanceMutationPendingRefresh(prev, note))
      } else {
        await returnCruiseCost({ cruiseId: cost.cruiseId, costId: cost.id, revision: cost.revision, reason: costActionText })
        const note = `Đã trả lại khoản chi phí "${descVi}" để vận hành rà soát lại.`
        setFeedback(note)
        setCostsResource(prev => markKeyedFinanceMutationPendingRefresh(prev, note))
      }
      setCostActionTarget(null)
      setCostActionText('')
      setReloadTick(t => t + 1)
    } catch (err) {
      if (err instanceof CleanCoreApiError && err.status === 409) {
        setModalConflict(true)
        setModalError('Khoản chi phí này đã thay đổi phiên bản hoặc trạng thái ở phiên khác. Bấm "Tải lại danh sách mới nhất" để đồng bộ trước khi thao tác tiếp.')
      } else if (err instanceof CleanCoreApiError && err.status === 403) {
        setModalError('Bạn không thể tự xác minh hoặc trả lại khoản chi phí do chính tài khoản của mình nộp lên (quy tắc tách biệt người nộp và người duyệt).')
      } else {
        setModalError(err instanceof CleanCoreApiError ? err.message : 'Không thể cập nhật trạng thái xác minh chi phí.')
      }
    } finally {
      setBusy(false)
    }
  }

  function handleCheckSettlementReadiness() {
    if (!genCruiseId.trim() || busy || readinessLoading) return
    setModalError(null)
    setReadinessReq(prev => ({ cruiseId: genCruiseId.trim(), tick: (prev?.tick ?? 0) + 1 }))
  }

  async function handleGenerateSettlements() {
    if (!genCruiseId.trim() || busy) return
    setBusy(true)
    setModalError(null)
    try {
      const created = await generateCruiseSettlements({ cruiseId: genCruiseId.trim() })
      const note = `Đã lập ${created.length} phiếu quyết toán cho chuyến. Mở từng phiếu để rà soát, điều chỉnh (nếu có) và chốt quyết toán.`
      setFeedback(note)
      setSettlementsResource(prev => markKeyedFinanceMutationPendingRefresh(prev, note))
      setGenerateOpen(false)
      setGenCruiseId('')
      setReadinessReq(null)
      setReloadTick(t => t + 1)
    } catch (err) {
      setModalError(err instanceof CleanCoreApiError ? err.message : 'Không thể lập phiếu quyết toán cho chuyến.')
    } finally {
      setBusy(false)
    }
  }

  function openSettlementDetail(id: string) {
    setModalError(null)
    setModalConflict(false)
    setPayAmount('')
    setPayDate(todayIctIsoDate())
    setPayRef('')
    setPayNote('')
    setAdjAmount('')
    setAdjReason('')
    setSettlementDetailReq(prev => ({ id, tick: (prev?.tick ?? 0) + 1 }))
  }

  async function handleFinalizeSettlement() {
    if (!selectedSettlement || busy || !canEditOrFinalizeSettlement(selectedSettlement.status)) return
    const dueCheck = validateSettlementFinalizeDueDate({
      approvedAmountVnd: selectedSettlement.approvedAmountVnd,
      dueDate: finalizeDueDate,
    })
    if (!dueCheck.ok) {
      setFinalizeDueDateError(dueCheck.error)
      window.requestAnimationFrame(() => document.getElementById('fin-finalize-due-date')?.focus())
      return
    }
    setBusy(true)
    setModalError(null)
    setFinalizeDueDateError(null)
    setModalConflict(false)
    try {
      const updated = await finalizeSettlement({
        settlementId: selectedSettlement.id,
        revision: selectedSettlement.revision,
        dueDate: dueCheck.dueDate,
      })
      paymentAttemptRef.current.reset()
      setConfirmFinalizeOpen(false)
      setFinalizeDueDate('')
      setFinalizeDueDateError(null)
      setSelectedSettlement(updated)
      const note = updated.dueDate
        ? `Đã chốt phiếu quyết toán ${updated.settlementCode} (hạn thanh toán ${formatIsoDateVn(updated.dueDate)}).`
        : `Đã chốt phiếu quyết toán ${updated.settlementCode}.`
      setFeedback(note)
      setSettlementsResource(prev => markKeyedFinanceMutationPendingRefresh(prev, note))
      setPayablesResource(prev => markKeyedFinanceMutationPendingRefresh(prev, note))
      setReloadTick(t => t + 1)
    } catch (err) {
      if (
        err instanceof CleanCoreApiError
        && (err.code === 'SETTLEMENT_DUE_DATE_REQUIRED' || err.code === 'SETTLEMENT_DUE_DATE_INVALID' || err.field === 'dueDate')
      ) {
        setFinalizeDueDateError(err.message)
        window.requestAnimationFrame(() => document.getElementById('fin-finalize-due-date')?.focus())
      } else {
        setConfirmFinalizeOpen(false)
        if (err instanceof CleanCoreApiError && err.status === 409) {
          setModalConflict(true)
          setModalError('Phiếu quyết toán đã thay đổi phiên bản hoặc điều kiện quyết toán của chuyến chưa thỏa mãn. Bấm "Tải lại phiên bản mới nhất" để kiểm tra.')
        } else {
          setModalError(err instanceof CleanCoreApiError ? err.message : 'Không thể chốt phiếu quyết toán.')
        }
      }
    } finally {
      setBusy(false)
    }
  }

  const completedCruisesLoading = generateOpen && generateOpenTick > 0 && completedCruisesSettledTick !== generateOpenTick

  useEffect(() => {
    if (!generateOpen || generateOpenTick === 0) return
    const controller = new AbortController()
    listCompletedCruisesForSettlement({ signal: controller.signal })
      .then(items => {
        if (controller.signal.aborted) return
        setCompletedCruises(items)
        setCompletedCruisesError(null)
        setCompletedCruisesSettledTick(generateOpenTick)
      })
      .catch(err => {
        if (controller.signal.aborted || (err instanceof CleanCoreApiError && err.kind === 'abort')) return
        setCompletedCruisesError(
          err instanceof CleanCoreApiError ? err.message : 'Chưa tải được danh sách chuyến đã hoàn thành.',
        )
        setCompletedCruisesSettledTick(generateOpenTick)
      })
    return () => controller.abort()
  }, [generateOpen, generateOpenTick])

  async function handleRecordPayment(e: FormEvent) {
    e.preventDefault()
    if (!selectedSettlement || busy || !canRecordSettlementPayment(selectedSettlement)) return
    const validated = validateSettlementPaymentInput({
      amountRaw: payAmount,
      paymentDate: payDate,
      evidenceRef: payRef,
      note: payNote,
      outstandingAmountVnd: selectedSettlement.outstandingAmountVnd,
    })
    if (!validated.ok) {
      setModalError(validated.error)
      return
    }
    const fingerprint = JSON.stringify({
      settlementId: selectedSettlement.id,
      amountVnd: validated.amountVnd,
      paymentDate: validated.paymentDate,
      evidenceRef: validated.evidenceRef,
    })
    setBusy(true)
    setModalError(null)
    setModalConflict(false)
    try {
      const clientPaymentId = paymentAttemptRef.current.keyFor(fingerprint)
      const updated = await recordSettlementPayment({
        settlementId: selectedSettlement.id,
        clientPaymentId,
        amountVnd: validated.amountVnd,
        paymentDate: validated.paymentDate,
        evidenceRef: validated.evidenceRef,
        note: validated.note,
      })
      paymentAttemptRef.current.reset()
      setSelectedSettlement(updated)
      setPayAmount('')
      setPayRef('')
      setPayNote('')
      const note = `Đã ghi nhận thanh toán ${formatVnd(validated.amountVnd)} cho phiếu ${updated.settlementCode}.`
      setFeedback(note)
      setSettlementsResource(prev => markKeyedFinanceMutationPendingRefresh(prev, note))
      setPayablesResource(prev => markKeyedFinanceMutationPendingRefresh(prev, note))
      setReloadTick(t => t + 1)
    } catch (err) {
      // Preserve Idempotency-Key across timeout/network/5xx retries to prevent double payment
      if (err instanceof CleanCoreApiError && isDefinitiveNonCreatedFinanceError(err.status, err.kind)) {
        paymentAttemptRef.current.reset()
      }
      if (err instanceof CleanCoreApiError && err.status === 409) {
        setModalConflict(true)
      }
      setModalError(
        err instanceof CleanCoreApiError && (err.kind === 'timeout' || err.kind === 'network')
          ? 'Mất kết nối hoặc quá thời gian phản hồi khi ghi nhận thanh toán. Hệ thống đã giữ nguyên mã định danh giao dịch — bạn có thể bấm lại để đối chiếu an toàn mà không bị ghi đúp.'
          : err instanceof CleanCoreApiError
            ? err.message
            : 'Không thể ghi nhận thanh toán quyết toán.',
      )
    } finally {
      setBusy(false)
    }
  }

  async function handleAddAdjustment(e: FormEvent) {
    e.preventDefault()
    if (!selectedSettlement || busy || !canEditOrFinalizeSettlement(selectedSettlement.status)) return
    const amt = parseSignedIntegerVnd(adjAmount)
    if (amt === null || amt === 0 || !adjReason.trim()) {
      setModalError('Vui lòng nhập số tiền điều chỉnh khác 0 và lý do điều chỉnh.')
      return
    }
    if (selectedSettlement.approvedAmountVnd + amt < 0) {
      setModalError('Số tiền điều chỉnh không được làm tổng giá trị quyết toán nhỏ hơn 0 ₫.')
      return
    }
    setBusy(true)
    setModalError(null)
    setModalConflict(false)
    try {
      const updated = await addSettlementAdjustment({
        settlementId: selectedSettlement.id,
        revision: selectedSettlement.revision,
        amountVnd: amt,
        reason: adjReason,
      })
      setSelectedSettlement(updated)
      setAdjAmount('')
      setAdjReason('')
      const note = `Đã thêm dòng điều chỉnh cho phiếu ${updated.settlementCode}.`
      setFeedback(note)
      setSettlementsResource(prev => markKeyedFinanceMutationPendingRefresh(prev, note))
      setPayablesResource(prev => markKeyedFinanceMutationPendingRefresh(prev, note))
      setReloadTick(t => t + 1)
    } catch (err) {
      if (err instanceof CleanCoreApiError && err.status === 409) {
        setModalConflict(true)
        setModalError('Phiếu quyết toán đã thay đổi phiên bản ở phiên khác. Bấm "Tải lại phiên bản mới nhất" trước khi thêm điều chỉnh.')
      } else {
        setModalError(err instanceof CleanCoreApiError ? err.message : 'Không thể ghi nhận điều chỉnh quyết toán.')
      }
    } finally {
      setBusy(false)
    }
  }

  function closeStatementDrawer() {
    setStatementReq(null)
    setStatementSupplierId(null)
    setStatementValidationError(null)
  }

  function loadSupplierStatement(supplierId: string, fromDate?: string, toDate?: string) {
    setStatementSupplierId(supplierId)
    setStatementValidationError(null)
    setStatementReq(prev => ({
      supplierId,
      from: fromDate || undefined,
      to: toDate || undefined,
      tick: (prev?.tick ?? 0) + 1,
    }))
  }

  function handleOpenSupplierStatement(supplierId: string) {
    setStatementFrom('')
    setStatementTo('')
    loadSupplierStatement(supplierId)
  }

  function handleFilterStatement(e: FormEvent) {
    e.preventDefault()
    if (!statementSupplierId || statementLoading) return
    if (isIncompleteOrInvalidDateSentinel(statementFrom) || isIncompleteOrInvalidDateSentinel(statementTo)) {
      setStatementValidationError('Khoảng ngày sao kê chưa đúng định dạng dd/MM/yyyy.')
      return
    }
    const validFrom = isValidIsoDateString(statementFrom) ? statementFrom : ''
    const validTo = isValidIsoDateString(statementTo) ? statementTo : ''
    if (validFrom && validTo && validFrom > validTo) {
      setStatementValidationError('Ngày kết thúc không được trước ngày bắt đầu.')
      return
    }
    loadSupplierStatement(statementSupplierId, validFrom, validTo)
  }

  const resolveCruiseCode = (cruiseId: string, directCode: string | null) =>
    directCode ?? cruiseCodeById.get(cruiseId) ?? '—'

  const resolveSupplierName = (supplierId: string, directName: string | null) =>
    directName ?? supplierNameById.get(supplierId) ?? 'Đối tác cung ứng'

  const selectedSettlementEditable = selectedSettlement ? canEditOrFinalizeSettlement(selectedSettlement.status) : false
  const selectedSettlementPayable = selectedSettlement ? canRecordSettlementPayment(selectedSettlement) : false
  const costQueryNorm = costQuery.trim().toLocaleLowerCase('vi-VN')
  const visibleCosts = costs.filter(c => {
    if (focusCruiseId && c.cruiseId !== focusCruiseId) return false
    if (costGroupFilter && c.costGroup !== costGroupFilter) return false
    if (!costQueryNorm) return true
    const code = resolveCruiseCode(c.cruiseId, c.cruiseCode).toLocaleLowerCase('vi-VN')
    const title = (c.cruiseTitle ?? '').toLocaleLowerCase('vi-VN')
    const desc = formatSettlementLineDescriptionVi(c.description).toLocaleLowerCase('vi-VN')
    const ref = (c.evidenceRef ?? '').toLocaleLowerCase('vi-VN')
    return code.includes(costQueryNorm) || title.includes(costQueryNorm) || desc.includes(costQueryNorm) || ref.includes(costQueryNorm)
  })
  const settleQueryNorm = settlementQuery.trim().toLocaleLowerCase('vi-VN')
  const visibleSettlements = settlements.filter(s => {
    if (focusCruiseId && s.cruiseId !== focusCruiseId) return false
    if (!settleQueryNorm) return true
    const code = s.settlementCode.toLocaleLowerCase('vi-VN')
    const sup = resolveSupplierName(s.supplierId, s.supplierName).toLocaleLowerCase('vi-VN')
    const cruise = resolveCruiseCode(s.cruiseId, s.cruiseCode).toLocaleLowerCase('vi-VN')
    return code.includes(settleQueryNorm) || sup.includes(settleQueryNorm) || cruise.includes(settleQueryNorm)
  })
  const focusCruiseDisplay = focusCruiseCode || (focusCruiseId ? cruiseCodeById.get(focusCruiseId) : null) || ''

  return (
    <div className={styles.pageStack}>
      <PageHeader
        title="Chi phí, quyết toán & công nợ"
        description="Xác minh chi phí thực tế sau chuyến, lập và thanh toán phiếu quyết toán đối tác, theo dõi công nợ và đối chiếu sổ giao dịch ngân hàng."
        actions={
          <div className={styles.actionRow}>
            <Button
              type="button"
              tone="secondary"
              autoWidth
              onClick={() => navigate('/overview')}
            >
              Đối soát thanh toán
            </Button>
            {tab === 'settlements' ? (
              <Button
                type="button"
                tone="primary"
                autoWidth
                onClick={() => {
                  setGenCruiseId(focusCruiseId)
                  setReadinessReq(null)
                  setManualCruiseEntry(false)
                  setModalError(null)
                  setGenerateOpenTick(t => t + 1)
                  setGenerateOpen(true)
                }}
              >
                Lập quyết toán theo chuyến
              </Button>
            ) : (
              <Button type="button" tone="secondary" autoWidth onClick={() => setReloadTick(t => t + 1)}>
                Tải lại dữ liệu
              </Button>
            )}
          </div>
        }
      />

      {feedback && !activeTabView.mutationRefreshFailed && <Notice tone="success" title="Đã cập nhật">{feedback}</Notice>}
      {activeTabView.mutationRefreshFailed && (
        <Notice tone="warning" title="Thao tác đã ghi nhận nhưng chưa thể tải lại danh sách mới nhất">
          <div className={styles.actionRow} style={{ justifyContent: 'space-between', alignItems: 'center' }}>
            <span>
              {activeTabView.lastMutationNote ?? feedback ?? 'Thao tác tài chính trước đó đã thành công trên máy chủ.'} Tuy nhiên bước tải lại dữ liệu gặp lỗi — các nút xác minh, chốt và thanh toán tạm khóa cho đến khi đồng bộ thành công.
            </span>
            <Button type="button" tone="secondary" size="compact" autoWidth onClick={() => setReloadTick(t => t + 1)}>
              Tải lại ngay
            </Button>
          </div>
        </Notice>
      )}
      {error && (
        <Notice tone="error" title="Không thể tải dữ liệu tài chính">
          <div className={styles.actionRow} style={{ justifyContent: 'space-between', alignItems: 'center' }}>
            <span>{error}</span>
            <Button type="button" tone="secondary" size="compact" autoWidth onClick={() => setReloadTick(t => t + 1)}>
              Thử tải lại
            </Button>
          </div>
        </Notice>
      )}
      {activeTabView.isStaleSnapshot && (
        <Notice tone="warning" title="Đang hiển thị bản chụp cũ (đã khóa thao tác ghi)">
          Dữ liệu bên dưới được tải lúc {formatVnDateTime(activeTabView.staleLoadedAtIso)} cho bộ lọc: {activeTabView.staleSummary ?? '—'}. Bấm "Thử tải lại" để đồng bộ trước khi xác minh, chốt phiếu hoặc thanh toán.
        </Notice>
      )}
      {focusCruiseId && (
        <Notice tone="info" title={`Đang lọc theo chuyến ${focusCruiseDisplay || 'đã chọn'}`}>
          <div className={styles.actionRow} style={{ justifyContent: 'space-between', alignItems: 'center' }}>
            <span>Chi phí thực tế, phiếu quyết toán và sổ giao dịch ngân hàng đang thu gọn theo chuyến đã chọn từ Tổng quan tài chính.</span>
            <Button
              type="button"
              tone="secondary"
              size="compact"
              autoWidth
              onClick={() => {
                setFocusCruiseId('')
                setFocusCruiseCode('')
                setCostsPage(0)
                setSettlementsPage(0)
                setBankPage(0)
                const nextParams = new URLSearchParams(searchParams)
                nextParams.delete('cruiseId')
                nextParams.delete('cruiseCode')
                setSearchParams(nextParams, { replace: true })
              }}
            >
              Xem tất cả chuyến
            </Button>
          </div>
        </Notice>
      )}

      <Tabs<FinanceOpsTab>
        id="finance-ops"
        label="Nghiệp vụ tài chính"
        value={tab}
        onChange={nextTab => {
          setTab(nextTab)
          setFeedback(null)
          const nextParams = new URLSearchParams(searchParams)
          nextParams.set('tab', nextTab)
          setSearchParams(nextParams, { replace: true })
        }}
        items={[
          { key: 'costs', label: 'Duyệt chi phí thực tế' },
          { key: 'settlements', label: 'Quyết toán đối tác' },
          { key: 'payables', label: 'Công nợ đối tác' },
          { key: 'bank', label: 'Sổ giao dịch ngân hàng' },
        ]}
      />

      {tab === 'costs' && (
        <Panel id="finance-ops-panel-costs" title={`Hàng đợi xác minh chi phí thực tế (${visibleCosts.length})`}>
          <div className={styles.filterRow}>
            <Field htmlFor="fin-cost-status" label="Lọc theo trạng thái duyệt">
              <select
                id="fin-cost-status"
                value={costStatusFilter}
                onChange={e => {
                  setCostStatusFilter(e.target.value)
                  setCostsPage(0)
                }}
              >
                <option value="">Tất cả trạng thái</option>
                <option value="SUBMITTED">Chờ tài chính duyệt</option>
                <option value="RETURNED">Đã trả lại</option>
                <option value="VERIFIED">Đã xác minh</option>
                <option value="MISSING">Chưa nộp duyệt</option>
              </select>
            </Field>
            <Field htmlFor="fin-cost-group" label="Nhóm chi phí">
              <select
                id="fin-cost-group"
                value={costGroupFilter}
                onChange={e => {
                  setCostGroupFilter(e.target.value as '' | 'MANAGEMENT' | 'OPERATION')
                  setCostsPage(0)
                }}
              >
                <option value="">Tất cả nhóm</option>
                <option value="MANAGEMENT">Chi phí quản lý</option>
                <option value="OPERATION">Chi phí vận hành</option>
              </select>
            </Field>
            <Field htmlFor="fin-cost-q" label="Tìm chuyến, mô tả hoặc chứng từ">
              <input
                id="fin-cost-q"
                type="search"
                placeholder="VD: OV-2701 hoặc HD-2026…"
                value={costQuery}
                onChange={e => {
                  setCostQuery(e.target.value)
                  setCostsPage(0)
                }}
              />
            </Field>
            {(costGroupFilter || costQuery.trim()) && (
              <Button
                type="button"
                tone="text"
                autoWidth
                onClick={() => {
                  setCostGroupFilter('')
                  setCostQuery('')
                  setCostsPage(0)
                }}
              >
                Đặt lại
              </Button>
            )}
          </div>
          {costsLoading ? (
            <Loading label="Đang tải danh sách chi phí thực tế…" />
          ) : error && visibleCosts.length === 0 ? null : visibleCosts.length === 0 ? (
            <Empty title="Không có khoản chi phí nào khớp bộ lọc hiện tại" />
          ) : (() => {
            const totalPages = Math.max(1, Math.ceil(visibleCosts.length / FIN_PAGE_SIZE))
            const safePage = Math.min(costsPage, totalPages - 1)
            const pagedCosts = visibleCosts.slice(safePage * FIN_PAGE_SIZE, (safePage + 1) * FIN_PAGE_SIZE)
            return (
              <>
                <DataTable
                  label="Danh sách chi phí thực tế chờ xác minh"
                  headers={['Chuyến', 'Loại & mô tả', 'Dự toán', 'Thực tế nộp', 'Chứng từ', 'Trạng thái', 'Thao tác']}
                  numericColumns={[2, 3]}
                  compact
                  stickyLastColumn
                >
                  {pagedCosts.map(c => {
                    const st = formatCostStatusVi(c.verificationStatus)
                    const cruiseCode = resolveCruiseCode(c.cruiseId, c.cruiseCode)
                    return (
                      <tr key={c.id}>
                        <td>
                          <div className={styles.nowrap}><strong>{cruiseCode}</strong></div>
                          {c.cruiseTitle && <div className={styles.metaText}>{c.cruiseTitle}</div>}
                        </td>
                        <td>
                          <strong>{formatCostTypeVi(c.costType)}</strong>
                          <div className={styles.metaText}>{formatSettlementLineDescriptionVi(c.description)}</div>
                          {c.returnReason && (
                            <div className={styles.warnText}>Lý do trả lại: {c.returnReason}</div>
                          )}
                        </td>
                        <td className={styles.numericCell}>{formatVnd(c.estimatedVnd)}</td>
                        <td className={styles.numericCell}><strong>{formatVnd(c.actualVnd)}</strong></td>
                        <td>{c.evidenceRef ?? '—'}</td>
                        <td className={styles.nowrap}><Badge label={st.label} tone={st.tone} /></td>
                        <td>
                          <div className={styles.actionRow}>
                            {c.verificationStatus === 'SUBMITTED' && (
                              <>
                                <Button
                                  type="button"
                                  tone="primary"
                                  size="compact"
                                  autoWidth
                                  disabled={costsView.mutationsLocked}
                                  onClick={() => {
                                    setCostActionTarget({ cost: c, action: 'verify' })
                                    setCostActionText('')
                                    setModalError(null)
                                  }}
                                >
                                  Xác minh
                                </Button>
                                <Button
                                  type="button"
                                  tone="secondary"
                                  size="compact"
                                  autoWidth
                                  disabled={costsView.mutationsLocked}
                                  onClick={() => {
                                    setCostActionTarget({ cost: c, action: 'return' })
                                    setCostActionText('')
                                    setModalError(null)
                                  }}
                                >
                                  Trả lại
                                </Button>
                              </>
                            )}
                            <Button type="button" tone="secondary" size="compact" autoWidth onClick={() => handleOpenCostHistory(c)}>
                              Lịch sử
                            </Button>
                          </div>
                        </td>
                      </tr>
                    )
                  })}
                </DataTable>
                <FinanceListPager
                  total={visibleCosts.length}
                  page={safePage}
                  pageSize={FIN_PAGE_SIZE}
                  itemLabel="khoản chi phí"
                  onPageChange={setCostsPage}
                />
              </>
            )
          })()}
        </Panel>
      )}

      {tab === 'settlements' && (
        <Panel id="finance-ops-panel-settlements" title={`Phiếu quyết toán đối tác (${visibleSettlements.length})`}>
          <div className={styles.filterRow}>
            <Field htmlFor="fin-settle-status" label="Trạng thái phiếu quyết toán">
              <select
                id="fin-settle-status"
                value={settlementStatusFilter}
                onChange={e => {
                  setSettlementStatusFilter(e.target.value)
                  setSettlementsPage(0)
                }}
              >
                <option value="">Tất cả trạng thái</option>
                <option value="READY_FOR_REVIEW">Chờ rà soát & chốt</option>
                <option value="DRAFT">Bản nháp</option>
                <option value="FINALIZED">Đã chốt (chờ / đang thanh toán)</option>
                <option value="PAID">Đã thanh toán đủ</option>
              </select>
            </Field>
            <Field htmlFor="fin-settle-q" label="Tìm mã phiếu, đối tác hoặc mã chuyến">
              <input
                id="fin-settle-q"
                type="search"
                placeholder="Nhập từ khóa tìm kiếm…"
                value={settlementQuery}
                onChange={e => {
                  setSettlementQuery(e.target.value)
                  setSettlementsPage(0)
                }}
              />
            </Field>
            {settlementQuery.trim() && (
              <Button
                type="button"
                tone="text"
                autoWidth
                onClick={() => {
                  setSettlementQuery('')
                  setSettlementsPage(0)
                }}
              >
                Đặt lại
              </Button>
            )}
          </div>
          {settlementsLoading ? (
            <Loading label="Đang tải danh sách phiếu quyết toán…" />
          ) : error && visibleSettlements.length === 0 ? null : visibleSettlements.length === 0 ? (
            <Empty title="Chưa có phiếu quyết toán nào khớp bộ lọc hiện tại" />
          ) : (() => {
            const totalPages = Math.max(1, Math.ceil(visibleSettlements.length / FIN_PAGE_SIZE))
            const safePage = Math.min(settlementsPage, totalPages - 1)
            const pagedSettlements = visibleSettlements.slice(safePage * FIN_PAGE_SIZE, (safePage + 1) * FIN_PAGE_SIZE)
            return (
              <>
                <DataTable
                  label="Phiếu quyết toán đối tác"
                  headers={['Mã phiếu', 'Đối tác / Chuyến', 'Loại quyết toán', 'Giá trị duyệt', 'Đã thanh toán', 'Còn phải trả', 'Trạng thái', '']}
                  numericColumns={[3, 4, 5]}
                  compact
                  stickyLastColumn
                >
                  {pagedSettlements.map(s => {
                    const st = formatSettlementStatusVi(s.status, s.paymentProgressStatus, s.obligationStatus)
                    const dueBadge = formatDueDateStatusVi(s)
                    const supName = resolveSupplierName(s.supplierId, s.supplierName)
                    const cruiseCode = resolveCruiseCode(s.cruiseId, s.cruiseCode)
                    return (
                      <tr key={s.id}>
                        <td className={styles.nowrap}><strong>{s.settlementCode}</strong></td>
                        <td>
                          <strong>{supName}</strong>
                          {cruiseCode !== '—' && <div className={styles.metaText}>Chuyến {cruiseCode}</div>}
                        </td>
                        <td className={styles.nowrap}>{s.settlementType === 'CREW_RENTAL' ? 'Thuê đội nhân sự' : 'Dịch vụ thương mại'}</td>
                        <td className={styles.numericCell}><strong>{formatVnd(s.approvedAmountVnd)}</strong></td>
                        <td className={styles.numericCell}>{formatVnd(s.paidAmountVnd)}</td>
                        <td className={styles.numericCell}><strong>{formatVnd(s.outstandingAmountVnd)}</strong></td>
                        <td className={styles.nowrap}>
                          <div><Badge label={st.label} tone={st.tone} /></div>
                          {dueBadge && (
                            <div style={{ marginTop: 4 }}>
                              <Badge label={dueBadge.label} tone={dueBadge.tone} />
                            </div>
                          )}
                          {s.dueDate && (s.dueDateStatus === 'OVERDUE' || s.dueDateStatus === 'DUE_TODAY') && (
                            <div className={styles.metaText}>Hạn: {formatIsoDateVn(s.dueDate)}</div>
                          )}
                        </td>
                        <td className={styles.nowrap}>
                          <Button type="button" tone="secondary" size="compact" autoWidth disabled={settlementDetailLoading || settlementsView.mutationsLocked} onClick={() => openSettlementDetail(s.id)}>
                            {canEditOrFinalizeSettlement(s.status) ? 'Rà soát & chốt' : 'Chi tiết & thanh toán'}
                          </Button>
                        </td>
                      </tr>
                    )
                  })}
                </DataTable>
                <FinanceListPager
                  total={visibleSettlements.length}
                  page={safePage}
                  pageSize={FIN_PAGE_SIZE}
                  itemLabel="phiếu quyết toán"
                  onPageChange={setSettlementsPage}
                />
              </>
            )
          })()}
        </Panel>
      )}

      {tab === 'payables' && (
        <Panel id="finance-ops-panel-payables" title={`Tổng hợp công nợ đối tác${payablesPage ? ` (${payablesPage.totalSuppliers})` : ''}`}>
          <div className={styles.filterRow} style={{ alignItems: 'flex-end' }}>
            <Field htmlFor="fin-payable-q" label="Tìm đối tác theo tên">
              <input
                id="fin-payable-q"
                type="search"
                placeholder="Nhập tên đối tác…"
                value={payablesQuery}
                onChange={e => {
                  setPayablesQuery(e.target.value)
                }}
              />
            </Field>
            <Field htmlFor="fin-payable-kind" label="Nhóm đối tác">
              <select
                id="fin-payable-kind"
                value={payablesKindFilter}
                onChange={e => {
                  setPayablesKindFilter(e.target.value as '' | 'SERVICE_ACTIVITY' | 'CREW')
                  setPayablesPageIdx(0)
                }}
              >
                <option value="">Tất cả nhóm</option>
                <option value="SERVICE_ACTIVITY">Đối tác dịch vụ & hoạt động</option>
                <option value="CREW">Đối tác đội nhân sự</option>
              </select>
            </Field>
            {(payablesQuery || debouncedPayablesQuery || payablesKindFilter || payablesPageIdx > 0) && (
              <Button
                type="button"
                tone="text"
                autoWidth
                onClick={() => {
                  setPayablesQuery('')
                  setDebouncedPayablesQuery('')
                  setPayablesKindFilter('')
                  setPayablesPageIdx(0)
                }}
              >
                Đặt lại bộ lọc
              </Button>
            )}
          </div>
          {payablesPage && (
            <div className={styles.kpiRow}>
              <div className={styles.kpiCard}>
                <span className={styles.kpiLabel}>
                  {payablesPage.hasCanonicalBreakdown ? 'Đã chốt chờ thanh toán' : 'Còn phải trả'}
                </span>
                <strong className={styles.kpiValue}>
                  {formatVnd(payablesPage.hasCanonicalBreakdown ? payablesPage.totalFinalizedOutstandingVnd : payablesPage.totalOutstandingVnd)}
                </strong>
              </div>
              <div className={styles.kpiCard}>
                <span className={styles.kpiLabel}>Tổng đã thanh toán</span>
                <strong className={styles.kpiValue}>{formatVnd(payablesPage.totalPaidVnd)}</strong>
              </div>
              <div className={styles.kpiCard}>
                <span className={styles.kpiLabel}>
                  {payablesPage.hasCanonicalBreakdown ? 'Chờ lập / chốt quyết toán' : 'Tổng phát sinh phải trả'}
                </span>
                <strong className={styles.kpiValue}>
                  {formatVnd(payablesPage.hasCanonicalBreakdown ? payablesPage.totalPendingSettlementVnd : payablesPage.totalAccruedPayableVnd)}
                </strong>
              </div>
              {payablesPage.hasCanonicalBreakdown && (
                <div className={styles.kpiCard}>
                  <span className={styles.kpiLabel}>Dự kiến chuyến sắp & đang chạy</span>
                  <strong className={styles.kpiValue}>
                    {formatVnd(payablesPage.totalPlannedCommittedVnd + payablesPage.totalInProgressVnd)}
                  </strong>
                </div>
              )}
              {payablesPage.totalOverdueFinalizedVnd > 0 && (
                <div className={styles.kpiCard}>
                  <span className={styles.kpiLabel}>Quá hạn thanh toán</span>
                  <strong className={styles.kpiValue} style={{ color: 'var(--danger, #c62828)' }}>
                    {formatVnd(payablesPage.totalOverdueFinalizedVnd)}
                  </strong>
                </div>
              )}
            </div>
          )}
          {payablesLoading ? (
            <Loading label="Đang tải công nợ đối tác…" />
          ) : error && (!payablesPage || payablesPage.items.length === 0) ? null : !payablesPage || payablesPage.items.length === 0 ? (
            <Empty title="Chưa có dữ liệu công nợ đối tác" />
          ) : (() => {
            const totalSuppliers = Math.max(payablesPage.totalSuppliers, payablesPage.items.length)
            const totalPages = Math.max(1, Math.ceil(totalSuppliers / FIN_PAGE_SIZE))
            const safePage = Math.min(payablesPageIdx, totalPages - 1)
            return (
              <>
                <DataTable
                  label="Bảng công nợ đối tác"
                  headers={
                    payablesPage.hasCanonicalBreakdown
                      ? ['Đối tác', 'Đã chốt (gồm ĐC)', 'Đã thanh toán', 'Đã chốt chờ trả', 'Chờ quyết toán', 'Dự kiến chuyến', '']
                      : ['Đối tác', 'Phát sinh', 'Đã quyết toán', 'Đã thanh toán', 'Còn nợ', 'Chưa lập phiếu', '']
                  }
                  numericColumns={[1, 2, 3, 4, 5]}
                  compact
                  stickyLastColumn
                >
                  {payablesPage.items.map(row => (
                    <tr key={row.supplierId}>
                      <td>
                        <strong>{row.supplierName}</strong>
                        <div className={styles.metaText}>
                          {row.supplierKind === 'CREW' ? 'Đối tác đội nhân sự' : 'Đối tác dịch vụ & hoạt động'}
                        </div>
                        {row.adjustmentVnd !== 0 && (
                          <div className={styles.metaText}>
                            Điều chỉnh quyết toán: {row.adjustmentVnd > 0 ? '+' : ''}{formatVnd(row.adjustmentVnd)}
                          </div>
                        )}
                        {row.discrepancyVnd !== 0 && (
                          <div className={styles.warnText}>
                            Chênh lệch quyết toán: {row.discrepancyVnd > 0 ? '+' : ''}{formatVnd(row.discrepancyVnd)}
                          </div>
                        )}
                        {row.overdueFinalizedVnd > 0 && (
                          <div className={styles.warnText} style={{ color: 'var(--danger, #c62828)' }}>
                            Quá hạn thanh toán: {formatVnd(row.overdueFinalizedVnd)}
                          </div>
                        )}
                        {row.unknownDueDateOutstandingVnd > 0 && (
                          <div className={styles.metaText}>
                            Chưa có hạn thanh toán: {formatVnd(row.unknownDueDateOutstandingVnd)}
                          </div>
                        )}
                      </td>
                      {payablesPage.hasCanonicalBreakdown ? (
                        <>
                          <td className={styles.numericCell}>{formatVnd(row.approvedSettlementVnd)}</td>
                          <td className={styles.numericCell}>{formatVnd(row.paidVnd)}</td>
                          <td className={styles.numericCell}><strong>{formatVnd(row.outstandingFinalizedVnd)}</strong></td>
                          <td className={styles.numericCell}>{formatVnd(row.pendingSettlementVnd)}</td>
                          <td className={styles.numericCell}>{formatVnd(row.plannedCommittedVnd + row.inProgressVnd)}</td>
                        </>
                      ) : (
                        <>
                          <td className={styles.numericCell}>{formatVnd(row.accruedPayableVnd)}</td>
                          <td className={styles.numericCell}>{formatVnd(row.approvedSettlementVnd)}</td>
                          <td className={styles.numericCell}>{formatVnd(row.paidVnd)}</td>
                          <td className={styles.numericCell}><strong>{formatVnd(row.outstandingVnd)}</strong></td>
                          <td className={styles.numericCell}>{formatVnd(row.unsettledAccruedVnd)}</td>
                        </>
                      )}
                      <td className={styles.nowrap}>
                        <Button type="button" tone="secondary" size="compact" autoWidth onClick={() => handleOpenSupplierStatement(row.supplierId)}>
                          Xem sao kê
                        </Button>
                      </td>
                    </tr>
                  ))}
                </DataTable>
                <FinanceListPager
                  total={totalSuppliers}
                  page={safePage}
                  pageSize={FIN_PAGE_SIZE}
                  itemLabel="đối tác"
                  onPageChange={setPayablesPageIdx}
                />
              </>
            )
          })()}
        </Panel>
      )}

      {tab === 'bank' && (
        <Panel id="finance-ops-panel-bank" title={`Sổ giao dịch ngân hàng đã xác minh (${bankTxns.length})`}>
          <div className={styles.filterRow} style={{ alignItems: 'flex-end' }}>
            <Field
              htmlFor="bank-from"
              label="Từ ngày"
              error={bankFromInvalid ? 'Ngày bắt đầu chưa hợp lệ (dd/MM/yyyy).' : undefined}
            >
              <CleanCoreDateInput id="bank-from" emitSentinels value={bankFrom} onChangeIso={v => { setBankFrom(v); setBankPage(0) }} />
            </Field>
            <Field
              htmlFor="bank-to"
              label="Đến ngày"
              error={
                bankToInvalid
                  ? 'Ngày kết thúc chưa hợp lệ (dd/MM/yyyy).'
                  : bankDateOrderError
                    ? 'Ngày kết thúc không được trước ngày bắt đầu.'
                    : undefined
              }
            >
              <CleanCoreDateInput id="bank-to" emitSentinels value={bankTo} onChangeIso={v => { setBankTo(v); setBankPage(0) }} />
            </Field>
            <Field htmlFor="bank-q" label="Mã đơn / mã giao dịch ngân hàng">
              <input
                id="bank-q"
                type="search"
                placeholder="Nhập mã tham chiếu…"
                value={bankQuery}
                onChange={e => {
                  setBankQuery(e.target.value)
                }}
              />
            </Field>
            {(bankFrom || bankTo || bankQuery || debouncedBankQuery || bankPage > 0) && (
              <Button
                type="button"
                tone="text"
                autoWidth
                onClick={() => {
                  setBankFrom('')
                  setBankTo('')
                  setBankQuery('')
                  setDebouncedBankQuery('')
                  setBankPage(0)
                }}
              >
                Đặt lại bộ lọc
              </Button>
            )}
          </div>
          {bankDateOrderError && (
            <Notice tone="warning" title="Khoảng ngày không hợp lệ">
              Vui lòng chọn ngày kết thúc lớn hơn hoặc bằng ngày bắt đầu để tra cứu sổ giao dịch ngân hàng.
            </Notice>
          )}
          {bankLoading ? (
            <Loading label="Đang tải sổ giao dịch ngân hàng…" />
          ) : bankDatesBlocked ? null : error && bankTxns.length === 0 ? null : bankTxns.length === 0 ? (
            <Empty title="Chưa có giao dịch ngân hàng nào trong khoảng lọc" />
          ) : (() => {
            const totalPages = Math.max(1, Math.ceil(bankTxns.length / FIN_PAGE_SIZE))
            const safePage = Math.min(bankPage, totalPages - 1)
            const pagedBank = bankTxns.slice(safePage * FIN_PAGE_SIZE, (safePage + 1) * FIN_PAGE_SIZE)
            return (
              <>
                <DataTable
                  label="Sổ giao dịch ngân hàng"
                  headers={['Thời điểm giao dịch', 'Mã tham chiếu', 'Đơn / Chuyến', 'Tài khoản nhận', 'Số tiền']}
                  numericColumns={[4]}
                  compact
                >
                  {pagedBank.map(tx => (
                    <tr key={tx.id}>
                      <td>
                        <div className={styles.nowrap}>{formatVnDateTime(tx.transactionAt ?? tx.verifiedAt)}</div>
                        {tx.verifiedAt && <div className={styles.metaText}>Xác minh: {formatVnDateTime(tx.verifiedAt)}</div>}
                      </td>
                      <td className={styles.nowrap}><strong>{tx.bankReferenceCode ?? '—'}</strong></td>
                      <td>{[tx.bookingCode ? `Đơn ${tx.bookingCode}` : null, tx.cruiseCode ? `Chuyến ${tx.cruiseCode}` : null].filter(Boolean).join(' · ') || 'Chưa gắn đơn'}</td>
                      <td className={styles.nowrap}>{tx.maskedAccount ?? '—'}</td>
                      <td className={styles.numericCell}><strong>{formatVnd(tx.amountVnd)}</strong></td>
                    </tr>
                  ))}
                </DataTable>
                <FinanceListPager
                  total={bankTxns.length}
                  page={safePage}
                  pageSize={FIN_PAGE_SIZE}
                  itemLabel="giao dịch"
                  onPageChange={setBankPage}
                />
              </>
            )
          })()}
        </Panel>
      )}

      {/* Verify / Return Cost Modal */}
      {costActionTarget && (
        <Modal
          title={costActionTarget.action === 'verify' ? 'Xác minh chi phí thực tế' : 'Trả lại khoản chi phí thực tế'}
          onClose={() => { if (!busy) { setCostActionTarget(null); setModalConflict(false) } }}
          busy={busy}
          dirty={Boolean(costActionText.trim())}
          footer={
            <div className={styles.modalFooter}>
              <Button type="button" tone="secondary" autoWidth data-overlay-dismiss disabled={busy} onClick={() => { setCostActionTarget(null); setModalConflict(false) }}>Hủy</Button>
              <Button type="submit" form="cc-fin-cost-action-form" tone={costActionTarget.action === 'verify' ? 'primary' : 'danger'} autoWidth busy={busy}>
                {costActionTarget.action === 'verify' ? 'Xác nhận duyệt' : 'Xác nhận trả lại'}
              </Button>
            </div>
          }
        >
          <form id="cc-fin-cost-action-form" className={styles.formStack} onSubmit={handleSubmitCostAction} noValidate>
            {modalError && (
              <Notice tone="error" title="Không thể thực hiện">
                <div>{modalError}</div>
                {modalConflict && (
                  <div style={{ marginTop: 8 }}>
                    <Button
                      type="button"
                      tone="secondary"
                      size="compact"
                      autoWidth
                      onClick={() => {
                        setCostActionTarget(null)
                        setModalConflict(false)
                        setModalError(null)
                        setReloadTick(t => t + 1)
                      }}
                    >
                      Tải lại danh sách mới nhất
                    </Button>
                  </div>
                )}
              </Notice>
            )}
            <p className={styles.summaryParagraph}>
              <strong>{formatSettlementLineDescriptionVi(costActionTarget.cost.description)}</strong> · Chuyến{' '}
              <strong>{resolveCruiseCode(costActionTarget.cost.cruiseId, costActionTarget.cost.cruiseCode)}</strong>
              {costActionTarget.cost.cruiseTitle ? ` (${costActionTarget.cost.cruiseTitle})` : ''} · Dự toán:{' '}
              {formatVnd(costActionTarget.cost.estimatedVnd)} · Thực tế: <strong>{formatVnd(costActionTarget.cost.actualVnd)}</strong>
            </p>
            <Field
              htmlFor="fin-cost-note"
              label={costActionTarget.action === 'verify' ? 'Ghi chú xác minh (tùy chọn)' : 'Lý do trả lại (bắt buộc) *'}
              hint={`${costActionText.length} / 500 ký tự`}
            >
              <textarea id="fin-cost-note" rows={3} maxLength={500} value={costActionText} onChange={e => setCostActionText(e.target.value)} disabled={busy} />
            </Field>
          </form>
        </Modal>
      )}

      {/* Cost Verification History Modal */}
      {costHistoryTarget && (
        <Modal
          title={`Lịch sử xác minh: ${formatSettlementLineDescriptionVi(costHistoryTarget.description)}`}
          wide
          protectChanges={false}
          onClose={closeCostHistoryModal}
          footer={<Button type="button" tone="secondary" autoWidth onClick={closeCostHistoryModal}>Đóng</Button>}
        >
          {costHistoryLoading ? (
            <Loading label="Đang tải lịch sử khoản chi phí…" />
          ) : costHistoryError ? (
            <Notice tone="error" title="Không thể tải lịch sử khoản chi phí">
              <div>{costHistoryError}</div>
              <div style={{ marginTop: 8 }}>
                <Button type="button" tone="secondary" size="compact" autoWidth onClick={() => setCostHistoryTick(t => t + 1)}>
                  Thử lại
                </Button>
              </div>
            </Notice>
          ) : costHistory.length === 0 ? (
            <Empty title="Chưa có lịch sử cập nhật cho khoản chi phí này" />
          ) : (
            <DataTable label="Lịch sử xác minh chi phí" headers={['Thời điểm', 'Thao tác', 'Giá trị thực tế', 'Chứng từ', 'Ghi chú']} compact>
              {costHistory.map(h => (
                <tr key={h.id}>
                  <td className={styles.nowrap}>{formatVnDateTime(h.occurredAt)}</td>
                  <td><strong>{formatCostHistoryActionVi(h.action)}</strong></td>
                  <td className={styles.nowrap}>{formatVnd(h.previousActualVnd)} → <strong>{formatVnd(h.newActualVnd)}</strong></td>
                  <td>{h.evidenceRef ?? '—'}</td>
                  <td>{h.note ?? '—'}</td>
                </tr>
              ))}
            </DataTable>
          )}
        </Modal>
      )}

      {/* Generate Cruise Settlements Modal */}
      {generateOpen && (
        <Modal
          title="Kiểm tra & lập phiếu quyết toán cho chuyến"
          wide
          onClose={() => { if (!busy && !readinessLoading) { setReadinessReq(null); setGenerateOpen(false) } }}
          busy={busy || readinessLoading}
          dirty={Boolean(genCruiseId.trim() && genCruiseId !== focusCruiseId)}
          footer={
            <div className={styles.modalFooter}>
              <Button type="button" tone="secondary" autoWidth data-overlay-dismiss disabled={busy || readinessLoading} onClick={() => { setReadinessReq(null); setGenerateOpen(false) }}>Đóng</Button>
              <Button type="button" tone="secondary" autoWidth busy={readinessLoading} disabled={busy || readinessLoading || !genCruiseId.trim()} onClick={handleCheckSettlementReadiness}>
                Kiểm tra điều kiện
              </Button>
              <Button type="button" tone="primary" autoWidth busy={busy} disabled={busy || readinessLoading || !genReadiness?.ready} onClick={() => void handleGenerateSettlements()}>
                Lập phiếu quyết toán
              </Button>
            </div>
          }
        >
          <div className={styles.formStack}>
            {(modalError || readinessError) && <Notice tone="error" title="Không thể xử lý">{modalError ?? readinessError}</Notice>}
            {completedCruisesLoading ? (
              <Loading label="Đang tải danh sách chuyến đã hoàn thành…" />
            ) : completedCruisesError && completedCruises.length === 0 && !manualCruiseEntry ? (
              <Notice tone="warning" title="Chưa tải được danh sách chuyến đã hoàn thành">
                <div>{completedCruisesError}</div>
                <div className={styles.actionRow} style={{ marginTop: 8 }}>
                  <Button
                    type="button"
                    tone="secondary"
                    size="compact"
                    autoWidth
                    onClick={() => setGenerateOpenTick(t => t + 1)}
                  >
                    Tải lại danh sách chuyến
                  </Button>
                  <Button
                    type="button"
                    tone="text"
                    size="compact"
                    autoWidth
                    onClick={() => { setManualCruiseEntry(true); setReadinessReq(null) }}
                  >
                    Nhập mã thủ công
                  </Button>
                </div>
              </Notice>
            ) : completedCruises.length > 0 && !manualCruiseEntry ? (
              <Field htmlFor="gen-settle-cruise-select" label="Chọn chuyến đã hoàn thành *">
                <select
                  id="gen-settle-cruise-select"
                  value={genCruiseId}
                  onChange={e => { setGenCruiseId(e.target.value); setReadinessReq(null) }}
                  disabled={busy || readinessLoading}
                >
                  <option value="">Chọn chuyến du thuyền…</option>
                  {completedCruises.map(c => (
                    <option key={c.cruiseId} value={c.cruiseId}>
                      {c.cruiseCode} — Đã hoàn thành
                    </option>
                  ))}
                </select>
              </Field>
            ) : completedCruises.length === 0 && !manualCruiseEntry ? (
              <Empty title="Chưa ghi nhận chuyến nào đã hoàn thành trong kỳ gần nhất">
                <div className={styles.actionRow} style={{ marginTop: 8 }}>
                  <Button type="button" tone="secondary" size="compact" autoWidth onClick={() => setGenerateOpenTick(t => t + 1)}>
                    Tải lại danh sách
                  </Button>
                  <Button type="button" tone="text" size="compact" autoWidth onClick={() => { setManualCruiseEntry(true); setReadinessReq(null) }}>
                    Nhập mã thủ công
                  </Button>
                </div>
              </Empty>
            ) : (
              <Field htmlFor="gen-settle-cruise" label="Mã chuyến cần lập quyết toán *">
                <input id="gen-settle-cruise" type="text" placeholder="Nhập mã chuyến từ hồ sơ điều hành…" value={genCruiseId} onChange={e => { setGenCruiseId(e.target.value); setReadinessReq(null) }} disabled={busy || readinessLoading} />
              </Field>
            )}
            {completedCruises.length > 0 && (
              <div>
                <Button
                  type="button"
                  tone="text"
                  size="compact"
                  autoWidth
                  disabled={busy || readinessLoading}
                  onClick={() => { setManualCruiseEntry(v => !v); setGenCruiseId(''); setReadinessReq(null) }}
                >
                  {manualCruiseEntry ? 'Quay lại chọn từ danh sách chuyến' : 'Chuyến không có trong danh sách? Nhập mã thủ công'}
                </Button>
              </div>
            )}
            {genReadiness && (
              <Notice
                tone={genReadiness.ready ? 'success' : 'warning'}
                title={genReadiness.ready ? `Chuyến ${genReadiness.cruiseCode} đã sẵn sàng lập quyết toán` : `Chuyến ${genReadiness.cruiseCode} còn ${genReadiness.blockingIssues.length} điều kiện chưa hoàn tất`}
              >
                <div>Nguồn thương mại: <strong>{genReadiness.commercialSourceCount}</strong> · Nguồn đội nhân sự: <strong>{genReadiness.crewSourceCount}</strong></div>
                {genReadiness.blockingIssues.length > 0 && (
                  <ul className={styles.issueList}>
                    {genReadiness.blockingIssues.map((iss, idx) => <li key={idx}>{formatReadinessIssueVi(iss)}</li>)}
                  </ul>
                )}
                {genReadiness.warningIssues.length > 0 && (
                  <ul className={styles.issueList}>
                    {genReadiness.warningIssues.map((warn, idx) => <li key={`w-${idx}`}>{formatReadinessWarningVi(warn)}</li>)}
                  </ul>
                )}
              </Notice>
            )}
          </div>
        </Modal>
      )}

      {/* Settlement Detail / Finalize / Payment / Adjustment Drawer */}
      {selectedSettlement && (
        <Modal
          variant="drawer"
          large
          title={`Phiếu quyết toán ${selectedSettlement.settlementCode}`}
          description={`${resolveSupplierName(selectedSettlement.supplierId, selectedSettlement.supplierName)} · Chuyến ${resolveCruiseCode(selectedSettlement.cruiseId, selectedSettlement.cruiseCode)} · Duyệt: ${formatVnd(selectedSettlement.approvedAmountVnd)} · Đã trả: ${formatVnd(selectedSettlement.paidAmountVnd)} · Còn phải trả: ${formatVnd(selectedSettlement.outstandingAmountVnd)}`}
          onClose={() => {
            if (!busy) {
              paymentAttemptRef.current.reset()
              setModalConflict(false)
              setSelectedSettlement(null)
            }
          }}
          busy={busy}
          dirty={Boolean(adjAmount.trim() || adjReason.trim() || payAmount.trim() || payRef.trim() || payNote.trim())}
          footer={
            <div className={styles.drawerFooter}>
              <Button
                type="button"
                tone="secondary"
                autoWidth
                data-overlay-dismiss
                disabled={busy}
                onClick={() => {
                  paymentAttemptRef.current.reset()
                  setConfirmFinalizeOpen(false)
                  setModalConflict(false)
                  setSelectedSettlement(null)
                }}
              >
                Đóng
              </Button>
              {selectedSettlementEditable && (
                <Button
                  type="button"
                  tone="primary"
                  autoWidth
                  disabled={busy}
                  onClick={() => {
                    setFinalizeDueDate('')
                    setFinalizeDueDateError(null)
                    setConfirmFinalizeOpen(true)
                  }}
                >
                  Chốt quyết toán
                </Button>
              )}
            </div>
          }
        >
          <div className={styles.sectionStack}>
            {modalError && (
              <Notice tone="error" title="Thao tác chưa hoàn tất">
                <div>{modalError}</div>
                {modalConflict && (
                  <div style={{ marginTop: 8 }}>
                      <Button
                        type="button"
                        tone="secondary"
                        size="compact"
                        autoWidth
                        disabled={busy || settlementDetailLoading}
                        onClick={() => openSettlementDetail(selectedSettlement.id)}
                      >
                        Tải lại phiên bản mới nhất
                      </Button>
                  </div>
                )}
              </Notice>
            )}

            <div className={styles.actionRow}>
              <Badge
                label={formatSettlementStatusVi(selectedSettlement.status, selectedSettlement.paymentProgressStatus, selectedSettlement.obligationStatus).label}
                tone={formatSettlementStatusVi(selectedSettlement.status, selectedSettlement.paymentProgressStatus, selectedSettlement.obligationStatus).tone}
              />
              {(() => {
                const dueBadge = formatDueDateStatusVi(selectedSettlement)
                return dueBadge ? <Badge label={dueBadge.label} tone={dueBadge.tone} /> : null
              })()}
              <span className={styles.metaText}>
                {selectedSettlement.settlementType === 'CREW_RENTAL' ? 'Quyết toán thuê đội nhân sự' : 'Quyết toán dịch vụ thương mại'}
                {selectedSettlement.finalizedAt ? ` · Chốt lúc ${formatVnDateTime(selectedSettlement.finalizedAt)}` : ''}
                {selectedSettlement.dueDate ? ` · Hạn thanh toán ${formatIsoDateVn(selectedSettlement.dueDate)}` : ''}
              </span>
            </div>

            {selectedSettlementEditable && (
              <Notice tone="info" title="Phiếu đang ở giai đoạn rà soát trước khi chốt">
                Kiểm tra các dòng quyết toán bên dưới, bổ sung dòng điều chỉnh nếu cần rồi bấm <strong>Chốt quyết toán</strong> ở cuối khung. Chỉ có thể ghi nhận đợt thanh toán cho đối tác sau khi phiếu đã chốt.
              </Notice>
            )}

            <div className={styles.blockStack}>
              <strong>Chi tiết dòng quyết toán ({selectedSettlement.lines.length})</strong>
              <DataTable label="Dòng quyết toán" headers={['Mô tả', 'Giá trị gộp', 'Hoa hồng', 'Phải trả']} numericColumns={[1, 2, 3]} compact>
                {selectedSettlement.lines.map(l => (
                  <tr key={l.id}>
                    <td>
                      <div>{formatSettlementLineDescriptionVi(l.description)}</div>
                      {l.adjustmentReason && <div className={styles.metaText}>Lý do điều chỉnh: {l.adjustmentReason}</div>}
                    </td>
                    <td className={styles.numericCell}>{formatVnd(l.grossVnd)}</td>
                    <td className={styles.numericCell}>{formatVnd(l.commissionVnd)}</td>
                    <td className={styles.numericCell}><strong>{formatVnd(l.payableVnd)}</strong></td>
                  </tr>
                ))}
                <tr>
                  <td>
                    <strong>Tổng cộng phiếu quyết toán</strong>
                    {selectedSettlement.adjustmentAmountVnd !== 0 && (
                      <div className={styles.metaText}>
                        Gồm điều chỉnh: {selectedSettlement.adjustmentAmountVnd > 0 ? '+' : ''}{formatVnd(selectedSettlement.adjustmentAmountVnd)}
                      </div>
                    )}
                  </td>
                  <td className={styles.numericCell}><strong>{formatVnd(selectedSettlement.grossAmountVnd)}</strong></td>
                  <td className={styles.numericCell}><strong>{formatVnd(selectedSettlement.commissionAmountVnd)}</strong></td>
                  <td className={styles.numericCell}><strong>{formatVnd(selectedSettlement.approvedAmountVnd)}</strong></td>
                </tr>
              </DataTable>
            </div>

            {selectedSettlementEditable && (
              <Panel title="Thêm dòng điều chỉnh trước khi chốt">
                <form className={styles.formStack} onSubmit={handleAddAdjustment} noValidate>
                  <div className={styles.formGrid}>
                    <Field
                      htmlFor="adj-amount"
                      label="Số tiền điều chỉnh (₫, +/-) *"
                      hint={(() => {
                        const parsed = parseSignedIntegerVnd(adjAmount)
                        if (parsed !== null && parsed !== 0) {
                          return `Hiển thị: ${parsed > 0 ? '+' : ''}${formatVnd(parsed)} · Tổng sau điều chỉnh: ${formatVnd(selectedSettlement.approvedAmountVnd + parsed)}`
                        }
                        return 'Nhập số nguyên dương hoặc âm (vd: -500000).'
                      })()}
                    >
                      <input id="adj-amount" type="text" placeholder="VD: -500.000" value={adjAmount} onChange={e => setAdjAmount(e.target.value)} disabled={busy} />
                    </Field>
                    <Field htmlFor="adj-reason" label="Lý do điều chỉnh *" hint={`${adjReason.length} / 500 ký tự`}>
                      <input id="adj-reason" type="text" maxLength={500} value={adjReason} onChange={e => setAdjReason(e.target.value)} disabled={busy} />
                    </Field>
                  </div>
                  <div>
                    <Button type="submit" tone="secondary" size="compact" autoWidth busy={busy}>Thêm điều chỉnh</Button>
                  </div>
                </form>
              </Panel>
            )}

            <div className={styles.blockStack}>
              <strong>Lịch sử thanh toán ({selectedSettlement.payments.length})</strong>
              {selectedSettlement.payments.length === 0 ? (
                <p className={styles.emptyParagraph}>Chưa có đợt thanh toán nào được ghi nhận.</p>
              ) : (
                <DataTable label="Lịch sử thanh toán quyết toán" headers={['Ngày thanh toán', 'Số tiền', 'Chứng từ', 'Ghi chú']} numericColumns={[1]} compact>
                  {selectedSettlement.payments.map(p => (
                    <tr key={p.id}>
                      <td className={styles.nowrap}>{formatLocalDateVn(p.paymentDate)}</td>
                      <td className={styles.numericCell}><strong>{formatVnd(p.amountVnd)}</strong></td>
                      <td>{p.evidenceRef ?? '—'}</td>
                      <td>{p.note ?? '—'}</td>
                    </tr>
                  ))}
                </DataTable>
              )}
            </div>

            {selectedSettlementPayable && (
              <Panel title="Ghi nhận đợt thanh toán cho đối tác">
                <form className={styles.formStack} onSubmit={handleRecordPayment} noValidate>
                  <div className={styles.formGrid}>
                    <Field
                      htmlFor="pay-amount"
                      label="Số tiền thanh toán (₫) *"
                      hint={(() => {
                        const parsed = parseSignedIntegerVnd(payAmount)
                        if (parsed !== null && parsed > 0) {
                          return `Hiển thị: ${formatVnd(parsed)} · Còn phải trả tối đa: ${formatVnd(selectedSettlement.outstandingAmountVnd)}`
                        }
                        return `Còn phải trả tối đa: ${formatVnd(selectedSettlement.outstandingAmountVnd)}`
                      })()}
                    >
                      <input
                        id="pay-amount"
                        type="text"
                        inputMode="numeric"
                        placeholder="VD: 5.000.000"
                        value={payAmount}
                        onChange={e => {
                          paymentAttemptRef.current.reset()
                          setPayAmount(e.target.value)
                        }}
                        disabled={busy}
                      />
                    </Field>
                    <Field
                      htmlFor="pay-date"
                      label="Ngày thanh toán *"
                      hint="Không lớn hơn ngày hôm nay (giờ Việt Nam)."
                    >
                      <CleanCoreDateInput
                        id="pay-date"
                        emitSentinels
                        value={payDate}
                        onChangeIso={next => {
                          paymentAttemptRef.current.reset()
                          setPayDate(next)
                        }}
                        disabled={busy}
                      />
                    </Field>
                  </div>
                  <div className={styles.formGrid}>
                    <Field htmlFor="pay-ref" label="Số ủy nhiệm chi / chứng từ *" hint={`${payRef.length} / 255 ký tự`}>
                      <input
                        id="pay-ref"
                        type="text"
                        maxLength={255}
                        placeholder="VD: UNC-20261230-001"
                        value={payRef}
                        onChange={e => {
                          paymentAttemptRef.current.reset()
                          setPayRef(e.target.value)
                        }}
                        disabled={busy}
                      />
                    </Field>
                    <Field htmlFor="pay-note" label="Ghi chú (tùy chọn)" hint={`${payNote.length} / 500 ký tự`}>
                      <input
                        id="pay-note"
                        type="text"
                        maxLength={500}
                        value={payNote}
                        onChange={e => {
                          paymentAttemptRef.current.reset()
                          setPayNote(e.target.value)
                        }}
                        disabled={busy}
                      />
                    </Field>
                  </div>
                  <div className={styles.actionRow}>
                    <Button type="submit" tone="primary" size="compact" autoWidth busy={busy}>Ghi nhận thanh toán</Button>
                    <Button
                      type="button"
                      tone="secondary"
                      size="compact"
                      autoWidth
                      disabled={busy}
                      onClick={() => {
                        paymentAttemptRef.current.reset()
                        setPayAmount(String(selectedSettlement.outstandingAmountVnd))
                      }}
                    >
                      Điền đủ số còn nợ ({formatVnd(selectedSettlement.outstandingAmountVnd)})
                    </Button>
                  </div>
                </form>
              </Panel>
            )}
          </div>
        </Modal>
      )}

      {/* Confirm Finalize Settlement Modal (R4-P0-01 + BE-SETTLE-01 V52 dueDate) */}
      {confirmFinalizeOpen && selectedSettlement && (
        <Modal
          title={`Xác nhận chốt phiếu quyết toán ${selectedSettlement.settlementCode}`}
          description="Thao tác chốt quyết toán sẽ khóa vĩnh viễn các dòng điều chỉnh và ngày đến hạn thanh toán."
          onClose={() => { if (!busy) setConfirmFinalizeOpen(false) }}
          busy={busy}
          protectChanges={false}
          footer={
            <div className={styles.modalFooter}>
              <Button type="button" tone="secondary" autoWidth disabled={busy} onClick={() => setConfirmFinalizeOpen(false)}>
                Hủy
              </Button>
              <Button type="button" tone="primary" autoWidth busy={busy} onClick={() => void handleFinalizeSettlement()}>
                Xác nhận chốt quyết toán
              </Button>
            </div>
          }
        >
          <div className={styles.sectionStack}>
            <Notice tone="warning" title="Không thể chỉnh sửa sau khi chốt">
              Sau khi chốt, phiếu quyết toán sẽ bị khóa không cho phép thêm/sửa dòng điều chỉnh hoặc thay đổi ngày đến hạn thanh toán, đồng thời mở trạng thái ghi nhận thanh toán cho đối tác.
            </Notice>
            <p className={styles.summaryParagraph}>
              Đối tác: <strong>{resolveSupplierName(selectedSettlement.supplierId, selectedSettlement.supplierName)}</strong> · Chuyến{' '}
              <strong>{resolveCruiseCode(selectedSettlement.cruiseId, selectedSettlement.cruiseCode)}</strong>
            </p>
            <p className={styles.summaryParagraph}>
              Tổng giá trị phê duyệt phải trả: <strong>{formatVnd(selectedSettlement.approvedAmountVnd)}</strong> ({selectedSettlement.lines.length} dòng quyết toán)
            </p>
            {selectedSettlement.approvedAmountVnd > 0 ? (
              <Field
                htmlFor="fin-finalize-due-date"
                label="Ngày đến hạn thanh toán *"
                hint="Bắt buộc chọn ngày đến hạn thanh toán (không trước ngày hôm nay theo giờ Việt Nam). Ngày này không thể thay đổi sau khi chốt."
                error={finalizeDueDateError ?? undefined}
              >
                <CleanCoreDateInput
                  id="fin-finalize-due-date"
                  emitSentinels
                  value={finalizeDueDate}
                  onChangeIso={next => {
                    setFinalizeDueDate(next)
                    if (finalizeDueDateError) setFinalizeDueDateError(null)
                  }}
                  disabled={busy}
                />
              </Field>
            ) : (
              <Notice tone="info" title="Phiếu không phát sinh công nợ (0 ₫)">
                Phiếu có tổng phê duyệt bằng 0&nbsp;₫ sẽ chuyển thẳng sang trạng thái kết thúc mà không cần chọn ngày đến hạn thanh toán.
              </Notice>
            )}
          </div>
        </Modal>
      )}

      {/* Supplier Statement Drawer */}
      {(statementLoading || statementTarget || statementError) && (
        <Modal
          variant="drawer"
          large
          protectChanges={false}
          title={statementTarget ? `Sao kê công nợ — ${statementTarget.supplierName}` : 'Sao kê công nợ đối tác'}
          onClose={closeStatementDrawer}
          footer={
            <Button
              type="button"
              tone="secondary"
              autoWidth
              onClick={closeStatementDrawer}
            >
              Đóng
            </Button>
          }
        >
          <div className={styles.sectionStack}>
            {statementSupplierId && (
              <form className={styles.filterRow} onSubmit={handleFilterStatement} noValidate style={{ alignItems: 'flex-end' }}>
                <Field htmlFor="stmt-from" label="Từ ngày">
                  <CleanCoreDateInput id="stmt-from" emitSentinels value={statementFrom} onChangeIso={setStatementFrom} disabled={statementLoading} />
                </Field>
                <Field htmlFor="stmt-to" label="Đến ngày">
                  <CleanCoreDateInput id="stmt-to" emitSentinels value={statementTo} onChangeIso={setStatementTo} disabled={statementLoading} />
                </Field>
                <Button type="submit" tone="secondary" size="compact" autoWidth disabled={statementLoading}>
                  Lọc kỳ sao kê
                </Button>
                {(statementFrom || statementTo) && (
                  <Button
                    type="button"
                    tone="text"
                    size="compact"
                    autoWidth
                    disabled={statementLoading}
                    onClick={() => {
                      setStatementFrom('')
                      setStatementTo('')
                      loadSupplierStatement(statementSupplierId)
                    }}
                  >
                    Toàn kỳ
                  </Button>
                )}
              </form>
            )}
            {statementError && (
              <Notice tone="error" title="Không thể tải sao kê công nợ">
                <div>{statementError}</div>
                {statementSupplierId && (
                  <div style={{ marginTop: 8 }}>
                    <Button
                      type="button"
                      tone="secondary"
                      size="compact"
                      autoWidth
                      onClick={() => loadSupplierStatement(statementSupplierId, isValidIsoDateString(statementFrom) ? statementFrom : undefined, isValidIsoDateString(statementTo) ? statementTo : undefined)}
                    >
                      Thử lại
                    </Button>
                  </div>
                )}
              </Notice>
            )}
            {statementLoading ? (
              <Loading label="Đang tải sao kê tài chính đối tác…" />
            ) : statementTarget && (
              <>
                <div className={styles.statementFacts}>
                  <div className={styles.factItem}>
                    <span className={styles.factLabel}>Đã chốt quyết toán</span>
                    <strong className={styles.factValue}>{formatVnd(statementTarget.approvedSettlementVnd)}</strong>
                  </div>
                  <div className={styles.factItem}>
                    <span className={styles.factLabel}>Đã thanh toán</span>
                    <strong className={styles.factValue}>{formatVnd(statementTarget.paidVnd)}</strong>
                  </div>
                  <div className={styles.factItem}>
                    <span className={styles.factLabel}>
                      {statementTarget.hasCanonicalBreakdown ? 'Đã chốt chờ trả' : 'Còn phải trả'}
                    </span>
                    <strong className={styles.factValue}>
                      {formatVnd(statementTarget.hasCanonicalBreakdown ? statementTarget.outstandingFinalizedVnd : statementTarget.outstandingVnd)}
                    </strong>
                  </div>
                  {statementTarget.hasCanonicalBreakdown ? (
                    <>
                      <div className={styles.factItem}>
                        <span className={styles.factLabel}>Chờ quyết toán</span>
                        <strong className={styles.factValue}>{formatVnd(statementTarget.pendingSettlementVnd)}</strong>
                      </div>
                      <div className={styles.factItem}>
                        <span className={styles.factLabel}>Dự kiến chuyến</span>
                        <strong className={styles.factValue}>
                          {formatVnd(statementTarget.plannedCommittedVnd + statementTarget.inProgressVnd)}
                        </strong>
                      </div>
                      {statementTarget.adjustmentVnd !== 0 && (
                        <div className={styles.factItem}>
                          <span className={styles.factLabel}>Điều chỉnh quyết toán</span>
                          <strong className={styles.factValue}>
                            {statementTarget.adjustmentVnd > 0 ? '+' : ''}{formatVnd(statementTarget.adjustmentVnd)}
                          </strong>
                        </div>
                      )}
                      {statementTarget.overdueFinalizedVnd > 0 && (
                        <div className={styles.factItem}>
                          <span className={styles.factLabel}>Quá hạn thanh toán</span>
                          <strong className={styles.factValue} style={{ color: 'var(--danger, #c62828)' }}>
                            {formatVnd(statementTarget.overdueFinalizedVnd)}
                          </strong>
                        </div>
                      )}
                      {statementTarget.unknownDueDateOutstandingVnd > 0 && (
                        <div className={styles.factItem}>
                          <span className={styles.factLabel}>Chưa có hạn thanh toán</span>
                          <strong className={styles.factValue}>
                            {formatVnd(statementTarget.unknownDueDateOutstandingVnd)}
                          </strong>
                        </div>
                      )}
                    </>
                  ) : (
                    <>
                      <div className={styles.factItem}>
                        <span className={styles.factLabel}>Phát sinh dịch vụ</span>
                        <strong className={styles.factValue}>{formatVnd(statementTarget.commercialPayableVnd)}</strong>
                      </div>
                      <div className={styles.factItem}>
                        <span className={styles.factLabel}>Phát sinh thuê đội</span>
                        <strong className={styles.factValue}>{formatVnd(statementTarget.crewRentalPayableVnd)}</strong>
                      </div>
                    </>
                  )}
                </div>
                {statementTarget.obligationBreakdown.length > 0 && (
                  <div className={styles.blockStack}>
                    <strong>Phân rã công nợ theo chuyến ({statementTarget.obligationBreakdown.length})</strong>
                    <DataTable
                      label="Phân rã công nợ theo chuyến của đối tác"
                      headers={['Chuyến / Loại', 'Trạng thái công nợ', 'Đã chốt / Gốc', 'Đã trả', 'Chờ trả']}
                      numericColumns={[2, 3, 4]}
                      compact
                    >
                      {statementTarget.obligationBreakdown.map(g => {
                        const isFin = g.settlementStatus === 'FINALIZED' || g.settlementStatus === 'PAID'
                        const dueBadge = formatDueDateStatusVi(g)
                        return (
                          <tr key={`${g.cruiseId}-${g.settlementType}`}>
                            <td>
                              <strong>{g.cruiseCode}</strong>
                              <div className={styles.metaText}>{formatSettlementTypeLabel(g.settlementType)}</div>
                            </td>
                            <td>
                              <div><Badge label={formatObligationStatusLabel(g.obligationStatus)} tone={obligationStatusTone(g.obligationStatus)} /></div>
                              {dueBadge && (
                                <div style={{ marginTop: 4 }}><Badge label={dueBadge.label} tone={dueBadge.tone} /></div>
                              )}
                              {g.readinessBlocker && (
                                <div className={styles.metaText}>{formatReadinessIssueVi(g.readinessBlocker)}</div>
                              )}
                            </td>
                            <td className={styles.numericCell}>
                              {formatVnd(isFin ? g.finalizedApprovedVnd : g.baseAmountVnd)}
                            </td>
                            <td className={styles.numericCell}>{formatVnd(g.paidVnd)}</td>
                            <td className={styles.numericCell}><strong>{formatVnd(g.outstandingFinalizedVnd)}</strong></td>
                          </tr>
                        )
                      })}
                    </DataTable>
                  </div>
                )}
                {statementTarget.settlements.length === 0 ? (
                  <Empty title="Đối tác chưa có phiếu quyết toán nào trong kỳ đã chọn" />
                ) : (
                  <DataTable
                    label="Phiếu quyết toán của đối tác"
                    headers={['Mã phiếu', 'Chuyến', 'Giá trị duyệt', 'Đã trả', 'Còn nợ', 'Trạng thái', '']}
                    numericColumns={[2, 3, 4]}
                    compact
                    stickyLastColumn
                  >
                    {statementTarget.settlements.map(s => {
                      const st = formatSettlementStatusVi(s.status, s.paymentProgressStatus, s.obligationStatus)
                      const dueBadge = formatDueDateStatusVi(s)
                      const cruiseCode = resolveCruiseCode(s.cruiseId, s.cruiseCode)
                      return (
                        <tr key={s.id}>
                          <td className={styles.nowrap}><strong>{s.settlementCode}</strong></td>
                          <td className={styles.nowrap}>{cruiseCode}</td>
                          <td className={styles.numericCell}>{formatVnd(s.approvedAmountVnd)}</td>
                          <td className={styles.numericCell}>{formatVnd(s.paidAmountVnd)}</td>
                          <td className={styles.numericCell}><strong>{formatVnd(s.outstandingAmountVnd)}</strong></td>
                          <td className={styles.nowrap}>
                            <div><Badge label={st.label} tone={st.tone} /></div>
                            {dueBadge && (
                              <div style={{ marginTop: 4 }}><Badge label={dueBadge.label} tone={dueBadge.tone} /></div>
                            )}
                          </td>
                          <td className={styles.nowrap}>
                            <Button
                              type="button"
                              tone="secondary"
                              size="compact"
                              autoWidth
                              onClick={() => {
                                closeStatementDrawer()
                                openSettlementDetail(s.id)
                              }}
                            >
                              Mở phiếu
                            </Button>
                          </td>
                        </tr>
                      )
                    })}
                  </DataTable>
                )}
              </>
            )}
          </div>
        </Modal>
      )}
    </div>
  )
}
