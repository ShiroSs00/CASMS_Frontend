import { useEffect, useState, type FormEvent } from 'react'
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
} from '@/shared/ui'
import { CleanCoreApiError } from '@/shared/api/clean-core-errors'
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

type FinanceOpsTab = 'costs' | 'settlements' | 'payables' | 'bank'

function formatVnd(amount: number | null | undefined): string {
  if (amount === null || amount === undefined || !Number.isFinite(amount)) return '—'
  return `${Math.round(amount).toLocaleString('vi-VN')} ₫`
}

function formatVnDateTime(iso: string | null | undefined): string {
  if (!iso) return '—'
  const dt = new Date(iso)
  if (!Number.isFinite(dt.getTime())) return iso
  return new Intl.DateTimeFormat('vi-VN', {
    timeZone: 'Asia/Ho_Chi_Minh',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).format(dt)
}

function formatLocalDateVn(localDate: string | null | undefined): string {
  if (!localDate) return '—'
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(localDate.trim())
  if (!m) return localDate
  return `${m[3]}/${m[2]}/${m[1]}`
}

function formatCostHistoryActionVi(action: string): string {
  switch (action.toUpperCase()) {
    case 'CREATED': return 'Khởi tạo chi phí'
    case 'UPDATED':
    case 'ACTUAL_UPDATED':
    case 'DRAFT_UPDATED': return 'Cập nhật số liệu thực tế'
    case 'SUBMITTED': return 'Gửi tài chính xác minh'
    case 'VERIFIED': return 'Tài chính đã xác minh'
    case 'RETURNED': return 'Tài chính trả lại chỉnh sửa'
    default: return 'Cập nhật xác minh'
  }
}

function parseSignedIntegerVnd(raw: string): number | null {
  const trimmed = raw.trim()
  if (!trimmed) return null
  const isSignedDigits = /^-?\d+$/.test(trimmed)
  const isSignedDotGrouped = /^-?\d{1,3}(?:\.\d{3})+$/.test(trimmed)
  if (!isSignedDigits && !isSignedDotGrouped) return null
  const amt = Number(trimmed.replace(/\./g, ''))
  return Number.isSafeInteger(amt) ? amt : null
}

function formatCostStatusVi(status: string): { label: string; tone: 'success' | 'warning' | 'info' | 'neutral' } {
  switch (status.toUpperCase()) {
    case 'VERIFIED': return { label: 'Đã xác minh', tone: 'success' }
    case 'SUBMITTED': return { label: 'Chờ tài chính duyệt', tone: 'info' }
    case 'RETURNED': return { label: 'Đã trả lại', tone: 'warning' }
    default: return { label: 'Chưa nộp duyệt', tone: 'neutral' }
  }
}

function formatCostTypeVi(type: string): string {
  switch (type.toUpperCase()) {
    case 'SHIP_CREW_RENTAL': return 'Thuê đội thuyền viên'
    case 'HOUSEKEEPING_RENTAL': return 'Thuê đội buồng phòng'
    case 'FUEL': return 'Nhiên liệu vận hành'
    case 'SHIP_PORT_FEE':
    case 'PORT_FEE': return 'Phí cảng & neo đậu'
    default: return 'Chi phí vận hành khác'
  }
}

function formatSettlementStatusVi(status: string): { label: string; tone: 'success' | 'warning' | 'info' | 'neutral' } {
  switch (status.toUpperCase()) {
    case 'FINALIZED':
    case 'PAID': return { label: status === 'PAID' ? 'Đã thanh toán đủ' : 'Đã chốt quyết toán', tone: 'success' }
    case 'PARTIALLY_PAID': return { label: 'Thanh toán một phần', tone: 'info' }
    case 'DRAFT': return { label: 'Bản nháp', tone: 'warning' }
    default: return { label: 'Đang theo dõi', tone: 'neutral' }
  }
}

function formatReadinessIssueVi(raw: string): string {
  const code = raw.trim().toUpperCase()
  if (code.startsWith('REFUND_PENDING')) return 'Còn hồ sơ hoàn tiền đối soát chưa xử lý xong.'
  if (code.startsWith('UNVERIFIED_ACTUAL_COSTS')) return 'Còn khoản chi phí thực tế chưa được Tài chính xác minh.'
  if (code.startsWith('SYNC_NOT_CLOSED')) return 'Chuyến chưa chốt đồng bộ dữ liệu ngoại tuyến.'
  if (code.startsWith('CRUISE_NOT_COMPLETED')) return 'Chuyến du thuyền chưa hoàn thành vận hành.'
  if (code.startsWith('OPEN_OFFLINE_REVIEWS')) return 'Còn bản ghi ngoại tuyến chưa rà soát.'
  return raw.includes('_') && raw === code ? 'Còn điều kiện bắt buộc trước khi lập phiếu quyết toán.' : raw
}

function generateClientUuid(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID()
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, ch => {
    const r = Math.floor(Math.random() * 16)
    const v = ch === 'x' ? r : (r & 0x3) | 0x8
    return v.toString(16)
  })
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

export function FinanceOperationsPage() {
  const [tab, setTab] = useState<FinanceOpsTab>('costs')
  const [reloadTick, setReloadTick] = useState(0)
  const [feedback, setFeedback] = useState<string | null>(null)
  const [errorState, setErrorState] = useState<{ key: string; message: string } | null>(null)

  // Costs queue state
  const [costStatusFilter, setCostStatusFilter] = useState('SUBMITTED')
  const [costs, setCosts] = useState<readonly FinanceCostVerificationView[]>([])
  const [costActionTarget, setCostActionTarget] = useState<{ cost: FinanceCostVerificationView; action: 'verify' | 'return' } | null>(null)
  const [costActionText, setCostActionText] = useState('')
  const [costHistoryTarget, setCostHistoryTarget] = useState<FinanceCostVerificationView | null>(null)
  const [costHistory, setCostHistory] = useState<readonly FinanceCostHistoryItem[]>([])
  const [costHistoryLoading, setCostHistoryLoading] = useState(false)

  // Settlements state
  const [settlementStatusFilter, setSettlementStatusFilter] = useState('')
  const [settlements, setSettlements] = useState<readonly SupplierSettlementView[]>([])
  const [generateOpen, setGenerateOpen] = useState(false)
  const [generateOpenTick, setGenerateOpenTick] = useState(0)
  const [completedCruisesSettledTick, setCompletedCruisesSettledTick] = useState(0)
  const [completedCruises, setCompletedCruises] = useState<readonly CompletedFinanceCruiseOption[]>([])
  const [manualCruiseEntry, setManualCruiseEntry] = useState(false)
  const [genCruiseId, setGenCruiseId] = useState('')
  const [genReadiness, setGenReadiness] = useState<SettlementReadinessView | null>(null)
  const [selectedSettlement, setSelectedSettlement] = useState<SupplierSettlementView | null>(null)
  const [payAmount, setPayAmount] = useState('')
  const [payDate, setPayDate] = useState('')
  const [payRef, setPayRef] = useState('')
  const [payNote, setPayNote] = useState('')
  const [adjAmount, setAdjAmount] = useState('')
  const [adjReason, setAdjReason] = useState('')

  // Supplier payables state
  const [payablesQuery, setPayablesQuery] = useState('')
  const [payablesPage, setPayablesPage] = useState<SupplierPayablesPage | null>(null)
  const [statementTarget, setStatementTarget] = useState<SupplierStatementView | null>(null)
  const [statementLoading, setStatementLoading] = useState(false)

  // Bank transactions state
  const [bankFrom, setBankFrom] = useState('')
  const [bankTo, setBankTo] = useState('')
  const [bankQuery, setBankQuery] = useState('')
  const [bankTxns, setBankTxns] = useState<readonly BankTransactionView[]>([])

  // Client-side pagination per tab (compact 10 rows/page)
  const [costsPage, setCostsPage] = useState(0)
  const [settlementsPage, setSettlementsPage] = useState(0)
  const [payablesPageIdx, setPayablesPageIdx] = useState(0)
  const [bankPage, setBankPage] = useState(0)
  const FIN_PAGE_SIZE = 10

  const [settledKey, setSettledKey] = useState('')
  const [busy, setBusy] = useState(false)
  const [modalError, setModalError] = useState<string | null>(null)

  const loadKey = `${tab}|${costStatusFilter}|${settlementStatusFilter}|${payablesQuery}|${bankFrom}|${bankTo}|${bankQuery}|${reloadTick}`
  const error = errorState?.key === loadKey ? errorState.message : null
  const setError = (message: string | null) => setErrorState(message ? { key: loadKey, message } : null)
  const costsLoading = tab === 'costs' && settledKey !== loadKey
  const settlementsLoading = tab === 'settlements' && settledKey !== loadKey
  const payablesLoading = tab === 'payables' && settledKey !== loadKey
  const bankLoading = tab === 'bank' && settledKey !== loadKey

  useEffect(() => {
    const controller = new AbortController()
    if (tab === 'costs') {
      listFinanceCosts({
        verificationStatus: costStatusFilter || undefined,
        signal: controller.signal,
      })
        .then(items => {
          if (!controller.signal.aborted) {
            setCosts(items)
            setSettledKey(loadKey)
          }
        })
        .catch(err => {
          if (controller.signal.aborted || (err instanceof CleanCoreApiError && err.kind === 'abort')) return
          setErrorState({ key: loadKey, message: err instanceof CleanCoreApiError ? err.message : 'Không thể tải danh sách chi phí cần xác minh.' })
          setSettledKey(loadKey)
        })
    } else if (tab === 'settlements') {
      listFinanceSettlements({
        status: settlementStatusFilter || undefined,
        signal: controller.signal,
      })
        .then(items => {
          if (!controller.signal.aborted) {
            setSettlements(items)
            setSettledKey(loadKey)
          }
        })
        .catch(err => {
          if (controller.signal.aborted || (err instanceof CleanCoreApiError && err.kind === 'abort')) return
          setErrorState({ key: loadKey, message: err instanceof CleanCoreApiError ? err.message : 'Không thể tải danh sách phiếu quyết toán đối tác.' })
          setSettledKey(loadKey)
        })
    } else if (tab === 'payables') {
      listSupplierPayables({ q: payablesQuery || undefined, page: 0, size: 50, signal: controller.signal })
        .then(res => {
          if (!controller.signal.aborted) {
            setPayablesPage(res)
            setSettledKey(loadKey)
          }
        })
        .catch(err => {
          if (controller.signal.aborted || (err instanceof CleanCoreApiError && err.kind === 'abort')) return
          setErrorState({ key: loadKey, message: err instanceof CleanCoreApiError ? err.message : 'Không thể tải bảng tổng hợp công nợ đối tác.' })
          setSettledKey(loadKey)
        })
    } else if (tab === 'bank') {
      listBankTransactions({
        from: bankFrom || undefined,
        to: bankTo || undefined,
        q: bankQuery || undefined,
        signal: controller.signal,
      })
        .then(items => {
          if (!controller.signal.aborted) {
            setBankTxns(items)
            setSettledKey(loadKey)
          }
        })
        .catch(err => {
          if (controller.signal.aborted || (err instanceof CleanCoreApiError && err.kind === 'abort')) return
          setErrorState({ key: loadKey, message: err instanceof CleanCoreApiError ? err.message : 'Không thể tải sổ giao dịch ngân hàng.' })
          setSettledKey(loadKey)
        })
    }
    return () => controller.abort()
  }, [tab, costStatusFilter, settlementStatusFilter, payablesQuery, bankFrom, bankTo, bankQuery, reloadTick, loadKey])

  async function handleOpenCostHistory(cost: FinanceCostVerificationView) {
    setCostHistoryTarget(cost)
    setCostHistory([])
    setCostHistoryLoading(true)
    setModalError(null)
    try {
      const items = await listCruiseCostHistory({ cruiseId: cost.cruiseId, costId: cost.id })
      setCostHistory(items)
    } catch (err) {
      setModalError(err instanceof CleanCoreApiError ? err.message : 'Không thể tải lịch sử duyệt khoản chi phí.')
    } finally {
      setCostHistoryLoading(false)
    }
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
    try {
      if (action === 'verify') {
        await verifyCruiseCost({ cruiseId: cost.cruiseId, costId: cost.id, revision: cost.revision, note: costActionText })
        setFeedback(`Đã xác minh chi phí thực tế cho "${cost.description}".`)
      } else {
        await returnCruiseCost({ cruiseId: cost.cruiseId, costId: cost.id, revision: cost.revision, reason: costActionText })
        setFeedback(`Đã trả lại khoản chi phí "${cost.description}" để vận hành rà soát lại.`)
      }
      setCostActionTarget(null)
      setCostActionText('')
      setReloadTick(t => t + 1)
    } catch (err) {
      setModalError(err instanceof CleanCoreApiError ? err.message : 'Không thể cập nhật trạng thái xác minh chi phí.')
    } finally {
      setBusy(false)
    }
  }

  async function handleCheckSettlementReadiness() {
    if (!genCruiseId.trim() || busy) return
    setBusy(true)
    setModalError(null)
    setGenReadiness(null)
    try {
      const res = await getCruiseSettlementReadiness({ cruiseId: genCruiseId.trim() })
      setGenReadiness(res)
    } catch (err) {
      setModalError(err instanceof CleanCoreApiError ? err.message : 'Không thể kiểm tra điều kiện quyết toán cho chuyến này.')
    } finally {
      setBusy(false)
    }
  }

  async function handleGenerateSettlements() {
    if (!genCruiseId.trim() || busy) return
    setBusy(true)
    setModalError(null)
    try {
      const created = await generateCruiseSettlements({ cruiseId: genCruiseId.trim() })
      setFeedback(`Đã lập ${created.length} phiếu quyết toán cho chuyến.`)
      setGenerateOpen(false)
      setGenCruiseId('')
      setGenReadiness(null)
      setReloadTick(t => t + 1)
    } catch (err) {
      setModalError(err instanceof CleanCoreApiError ? err.message : 'Không thể lập phiếu quyết toán cho chuyến.')
    } finally {
      setBusy(false)
    }
  }

  async function openSettlementDetail(id: string) {
    setModalError(null)
    setPayAmount('')
    setPayDate('')
    setPayRef('')
    setPayNote('')
    setAdjAmount('')
    setAdjReason('')
    setBusy(true)
    try {
      const detail = await getFinanceSettlement({ settlementId: id })
      setSelectedSettlement(detail)
    } catch (err) {
      setError(err instanceof CleanCoreApiError ? err.message : 'Không thể tải chi tiết phiếu quyết toán.')
    } finally {
      setBusy(false)
    }
  }

  async function handleFinalizeSettlement() {
    if (!selectedSettlement || busy) return
    setBusy(true)
    setModalError(null)
    try {
      const updated = await finalizeSettlement({ settlementId: selectedSettlement.id, revision: selectedSettlement.revision })
      setSelectedSettlement(updated)
      setFeedback(`Đã chốt phiếu quyết toán ${updated.settlementCode}.`)
      setReloadTick(t => t + 1)
    } catch (err) {
      setModalError(err instanceof CleanCoreApiError ? err.message : 'Không thể chốt phiếu quyết toán.')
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
        setCompletedCruisesSettledTick(generateOpenTick)
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setCompletedCruisesSettledTick(generateOpenTick)
        }
      })
    return () => controller.abort()
  }, [generateOpen, generateOpenTick])

  async function handleRecordPayment(e: FormEvent) {
    e.preventDefault()
    if (!selectedSettlement || busy) return
    const amt = parseSignedIntegerVnd(payAmount)
    if (amt === null || amt <= 0 || !payDate) {
      setModalError('Vui lòng nhập số tiền thanh toán nguyên dương và ngày thanh toán.')
      return
    }
    setBusy(true)
    setModalError(null)
    try {
      const updated = await recordSettlementPayment({
        settlementId: selectedSettlement.id,
        clientPaymentId: generateClientUuid(),
        amountVnd: amt,
        paymentDate: payDate,
        evidenceRef: payRef,
        note: payNote,
      })
      setSelectedSettlement(updated)
      setPayAmount('')
      setPayRef('')
      setPayNote('')
      setFeedback(`Đã ghi nhận thanh toán ${formatVnd(amt)} cho phiếu ${updated.settlementCode}.`)
      setReloadTick(t => t + 1)
    } catch (err) {
      setModalError(err instanceof CleanCoreApiError ? err.message : 'Không thể ghi nhận thanh toán quyết toán.')
    } finally {
      setBusy(false)
    }
  }

  async function handleAddAdjustment(e: FormEvent) {
    e.preventDefault()
    if (!selectedSettlement || busy) return
    const amt = parseSignedIntegerVnd(adjAmount)
    if (amt === null || amt === 0 || !adjReason.trim()) {
      setModalError('Vui lòng nhập số tiền điều chỉnh khác 0 và lý do điều chỉnh.')
      return
    }
    setBusy(true)
    setModalError(null)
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
      setFeedback(`Đã thêm dòng điều chỉnh cho phiếu ${updated.settlementCode}.`)
      setReloadTick(t => t + 1)
    } catch (err) {
      setModalError(err instanceof CleanCoreApiError ? err.message : 'Không thể ghi nhận điều chỉnh quyết toán.')
    } finally {
      setBusy(false)
    }
  }

  async function handleOpenSupplierStatement(supplierId: string) {
    setStatementTarget(null)
    setStatementLoading(true)
    setModalError(null)
    try {
      const stmt = await getSupplierStatement({ supplierId })
      setStatementTarget(stmt)
    } catch (err) {
      setError(err instanceof CleanCoreApiError ? err.message : 'Không thể tải sao kê tài chính đối tác.')
    } finally {
      setStatementLoading(false)
    }
  }

  return (
    <div style={{ display: 'grid', gap: 16 }}>
      <PageHeader
        title="Chi phí, quyết toán & công nợ"
        description="Xác minh chi phí thực tế sau chuyến, lập và thanh toán phiếu quyết toán đối tác, theo dõi công nợ và đối chiếu sổ giao dịch ngân hàng."
        actions={
          tab === 'settlements' ? (
            <Button
              type="button"
              tone="primary"
              autoWidth
              onClick={() => {
                setGenCruiseId('')
                setGenReadiness(null)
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
          )
        }
      />

      {feedback && <Notice tone="success" title="Đã cập nhật">{feedback}</Notice>}
      {error && <Notice tone="error" title="Không thể tải dữ liệu tài chính">{error}</Notice>}

      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }} role="tablist" aria-label="Nghiệp vụ tài chính">
        {([
          ['costs', 'Duyệt chi phí thực tế'],
          ['settlements', 'Quyết toán đối tác'],
          ['payables', 'Công nợ đối tác'],
          ['bank', 'Sổ giao dịch ngân hàng'],
        ] as const).map(([key, label]) => (
          <Button
            key={key}
            type="button"
            tone={tab === key ? 'primary' : 'secondary'}
            size="compact"
            autoWidth
            onClick={() => setTab(key)}
          >
            {label}
          </Button>
        ))}
      </div>

      {tab === 'costs' && (
        <Panel title={`Hàng đợi xác minh chi phí thực tế (${costs.length})`}>
          <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'flex-end', marginBottom: 12 }}>
            <Field htmlFor="fin-cost-status" label="Lọc theo trạng thái duyệt">
              <select id="fin-cost-status" value={costStatusFilter} onChange={e => { setCostStatusFilter(e.target.value); setCostsPage(0) }}>
                <option value="">Tất cả trạng thái</option>
                <option value="SUBMITTED">Chờ tài chính duyệt</option>
                <option value="RETURNED">Đã trả lại</option>
                <option value="VERIFIED">Đã xác minh</option>
                <option value="MISSING">Chưa nộp duyệt</option>
              </select>
            </Field>
          </div>
          {costsLoading ? (
            <Loading label="Đang tải danh sách chi phí thực tế…" />
          ) : error && costs.length === 0 ? null : costs.length === 0 ? (
            <Empty title="Không có khoản chi phí nào khớp bộ lọc hiện tại" />
          ) : (() => {
            const totalPages = Math.max(1, Math.ceil(costs.length / FIN_PAGE_SIZE))
            const safePage = Math.min(costsPage, totalPages - 1)
            const pagedCosts = costs.slice(safePage * FIN_PAGE_SIZE, (safePage + 1) * FIN_PAGE_SIZE)
            return (
            <>
            <DataTable
              label="Danh sách chi phí thực tế chờ xác minh"
              headers={['Loại & mô tả', 'Dự toán', 'Thực tế nộp', 'Chứng từ', 'Trạng thái', 'Thao tác']}
              numericColumns={[1, 2]}
              compact
            >
              {pagedCosts.map(c => {
                const st = formatCostStatusVi(c.verificationStatus)
                return (
                  <tr key={c.id}>
                    <td>
                      <strong>{formatCostTypeVi(c.costType)}</strong>
                      <div style={{ fontSize: '0.8rem', color: 'var(--muted, #506777)' }}>{c.description}</div>
                      {c.returnReason && (
                        <div style={{ fontSize: '0.8rem', color: 'var(--warn, #995700)' }}>Lý do trả lại: {c.returnReason}</div>
                      )}
                    </td>
                    <td>{formatVnd(c.estimatedVnd)}</td>
                    <td><strong>{formatVnd(c.actualVnd)}</strong></td>
                    <td>{c.evidenceRef ?? '—'}</td>
                    <td><Badge label={st.label} tone={st.tone} /></td>
                    <td>
                      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                        {c.verificationStatus === 'SUBMITTED' && (
                          <>
                            <Button
                              type="button"
                              tone="primary"
                              size="compact"
                              autoWidth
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
                        <Button type="button" tone="secondary" size="compact" autoWidth onClick={() => void handleOpenCostHistory(c)}>
                          Lịch sử
                        </Button>
                      </div>
                    </td>
                  </tr>
                )
              })}
            </DataTable>
            <FinanceListPager
              total={costs.length}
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
        <Panel title={`Phiếu quyết toán đối tác (${settlements.length})`}>
          <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'flex-end', marginBottom: 12 }}>
            <Field htmlFor="fin-settle-status" label="Trạng thái phiếu quyết toán">
              <select id="fin-settle-status" value={settlementStatusFilter} onChange={e => { setSettlementStatusFilter(e.target.value); setSettlementsPage(0) }}>
                <option value="">Tất cả</option>
                <option value="DRAFT">Bản nháp</option>
                <option value="FINALIZED">Đã chốt</option>
                <option value="PARTIALLY_PAID">Thanh toán một phần</option>
                <option value="PAID">Đã thanh toán đủ</option>
              </select>
            </Field>
          </div>
          {settlementsLoading ? (
            <Loading label="Đang tải danh sách phiếu quyết toán…" />
          ) : error && settlements.length === 0 ? null : settlements.length === 0 ? (
            <Empty title="Chưa có phiếu quyết toán nào" />
          ) : (() => {
            const totalPages = Math.max(1, Math.ceil(settlements.length / FIN_PAGE_SIZE))
            const safePage = Math.min(settlementsPage, totalPages - 1)
            const pagedSettlements = settlements.slice(safePage * FIN_PAGE_SIZE, (safePage + 1) * FIN_PAGE_SIZE)
            return (
            <>
            <DataTable
              label="Phiếu quyết toán đối tác"
              headers={['Mã phiếu', 'Loại quyết toán', 'Giá trị duyệt', 'Đã thanh toán', 'Còn phải trả', 'Trạng thái', '']}
              numericColumns={[2, 3, 4]}
              compact
            >
              {pagedSettlements.map(s => {
                const st = formatSettlementStatusVi(s.status)
                return (
                  <tr key={s.id}>
                    <td><strong>{s.settlementCode}</strong></td>
                    <td>{s.settlementType === 'CREW_RENTAL' ? 'Thuê đội nhân sự' : 'Dịch vụ thương mại'}</td>
                    <td><strong>{formatVnd(s.approvedAmountVnd)}</strong></td>
                    <td>{formatVnd(s.paidAmountVnd)}</td>
                    <td><strong>{formatVnd(s.outstandingAmountVnd)}</strong></td>
                    <td><Badge label={st.label} tone={st.tone} /></td>
                    <td>
                      <Button type="button" tone="secondary" size="compact" autoWidth onClick={() => void openSettlementDetail(s.id)}>
                        Chi tiết & thanh toán
                      </Button>
                    </td>
                  </tr>
                )
              })}
            </DataTable>
            <FinanceListPager
              total={settlements.length}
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
        <Panel title={`Tổng hợp công nợ đối tác${payablesPage ? ` (${payablesPage.totalSuppliers})` : ''}`}>
          <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'flex-end', marginBottom: 12 }}>
            <Field htmlFor="fin-payable-q" label="Tìm đối tác theo tên">
              <input id="fin-payable-q" type="search" placeholder="Nhập tên đối tác…" value={payablesQuery} onChange={e => { setPayablesQuery(e.target.value); setPayablesPageIdx(0) }} />
            </Field>
          </div>
          {payablesPage && (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 12, marginBottom: 14 }}>
              <div style={{ padding: 12, borderRadius: 8, border: '1px solid var(--border-soft, #d5e0e4)' }}>
                <div style={{ fontSize: '0.8rem', color: 'var(--muted, #506777)' }}>Tổng phát sinh phải trả</div>
                <strong>{formatVnd(payablesPage.totalAccruedPayableVnd)}</strong>
              </div>
              <div style={{ padding: 12, borderRadius: 8, border: '1px solid var(--border-soft, #d5e0e4)' }}>
                <div style={{ fontSize: '0.8rem', color: 'var(--muted, #506777)' }}>Tổng đã thanh toán</div>
                <strong>{formatVnd(payablesPage.totalPaidVnd)}</strong>
              </div>
              <div style={{ padding: 12, borderRadius: 8, border: '1px solid var(--border-soft, #d5e0e4)' }}>
                <div style={{ fontSize: '0.8rem', color: 'var(--muted, #506777)' }}>Còn phải trả</div>
                <strong>{formatVnd(payablesPage.totalOutstandingVnd)}</strong>
              </div>
            </div>
          )}
          {payablesLoading ? (
            <Loading label="Đang tải công nợ đối tác…" />
          ) : error && (!payablesPage || payablesPage.items.length === 0) ? null : !payablesPage || payablesPage.items.length === 0 ? (
            <Empty title="Chưa có dữ liệu công nợ đối tác" />
          ) : (() => {
            const totalPages = Math.max(1, Math.ceil(payablesPage.items.length / FIN_PAGE_SIZE))
            const safePage = Math.min(payablesPageIdx, totalPages - 1)
            const pagedPayables = payablesPage.items.slice(safePage * FIN_PAGE_SIZE, (safePage + 1) * FIN_PAGE_SIZE)
            return (
            <>
            <DataTable
              label="Bảng công nợ đối tác"
              headers={['Đối tác', 'Phát sinh', 'Đã quyết toán', 'Đã thanh toán', 'Còn nợ', 'Chưa lập phiếu', '']}
              numericColumns={[1, 2, 3, 4, 5]}
              compact
            >
              {pagedPayables.map(row => (
                <tr key={row.supplierId}>
                  <td>
                    <strong>{row.supplierName}</strong>
                    <div style={{ fontSize: '0.78rem', color: 'var(--muted, #506777)' }}>
                      {row.supplierKind === 'CREW' ? 'Đối tác đội nhân sự' : 'Đối tác dịch vụ & hoạt động'}
                    </div>
                  </td>
                  <td>{formatVnd(row.accruedPayableVnd)}</td>
                  <td>{formatVnd(row.approvedSettlementVnd)}</td>
                  <td>{formatVnd(row.paidVnd)}</td>
                  <td><strong>{formatVnd(row.outstandingVnd)}</strong></td>
                  <td>{formatVnd(row.unsettledAccruedVnd)}</td>
                  <td>
                    <Button type="button" tone="secondary" size="compact" autoWidth onClick={() => void handleOpenSupplierStatement(row.supplierId)}>
                      Xem sao kê
                    </Button>
                  </td>
                </tr>
              ))}
            </DataTable>
            <FinanceListPager
              total={payablesPage.items.length}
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
        <Panel title={`Sổ giao dịch ngân hàng đã xác minh (${bankTxns.length})`}>
          <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'flex-end', marginBottom: 12 }}>
            <Field htmlFor="bank-from" label="Từ ngày"><CleanCoreDateInput id="bank-from" value={bankFrom} onChangeIso={v => { setBankFrom(v); setBankPage(0) }} /></Field>
            <Field htmlFor="bank-to" label="Đến ngày"><CleanCoreDateInput id="bank-to" value={bankTo} onChangeIso={v => { setBankTo(v); setBankPage(0) }} /></Field>
            <Field htmlFor="bank-q" label="Mã đơn / mã giao dịch ngân hàng">
              <input id="bank-q" type="search" placeholder="Nhập mã tham chiếu…" value={bankQuery} onChange={e => { setBankQuery(e.target.value); setBankPage(0) }} />
            </Field>
          </div>
          {bankLoading ? (
            <Loading label="Đang tải sổ giao dịch ngân hàng…" />
          ) : error && bankTxns.length === 0 ? null : bankTxns.length === 0 ? (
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
                    <div>{formatVnDateTime(tx.transactionAt ?? tx.verifiedAt)}</div>
                    {tx.verifiedAt && <div style={{ fontSize: '0.78rem', color: 'var(--muted, #506777)' }}>Xác minh: {formatVnDateTime(tx.verifiedAt)}</div>}
                  </td>
                  <td><strong>{tx.bankReferenceCode ?? '—'}</strong></td>
                  <td>{[tx.bookingCode ? `Đơn ${tx.bookingCode}` : null, tx.cruiseCode ? `Chuyến ${tx.cruiseCode}` : null].filter(Boolean).join(' · ') || 'Chưa gắn đơn'}</td>
                  <td>{tx.maskedAccount ?? '—'}</td>
                  <td><strong>{formatVnd(tx.amountVnd)}</strong></td>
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
          onClose={() => { if (!busy) setCostActionTarget(null) }}
          busy={busy}
          footer={
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
              <Button type="button" tone="secondary" autoWidth disabled={busy} onClick={() => setCostActionTarget(null)}>Hủy</Button>
              <Button type="submit" form="cc-fin-cost-action-form" tone={costActionTarget.action === 'verify' ? 'primary' : 'danger'} autoWidth busy={busy}>
                {costActionTarget.action === 'verify' ? 'Xác nhận duyệt' : 'Xác nhận trả lại'}
              </Button>
            </div>
          }
        >
          <form id="cc-fin-cost-action-form" style={{ display: 'grid', gap: 12 }} onSubmit={handleSubmitCostAction} noValidate>
            {modalError && <Notice tone="error" title="Không thể thực hiện">{modalError}</Notice>}
            <p style={{ margin: 0 }}>
              <strong>{costActionTarget.cost.description}</strong> · Dự toán: {formatVnd(costActionTarget.cost.estimatedVnd)} · Thực tế: <strong>{formatVnd(costActionTarget.cost.actualVnd)}</strong>
            </p>
            <Field
              htmlFor="fin-cost-note"
              label={costActionTarget.action === 'verify' ? 'Ghi chú xác minh (tùy chọn)' : 'Lý do trả lại (bắt buộc) *'}
            >
              <textarea id="fin-cost-note" rows={3} maxLength={1000} value={costActionText} onChange={e => setCostActionText(e.target.value)} disabled={busy} />
            </Field>
          </form>
        </Modal>
      )}

      {/* Cost Verification History Modal */}
      {costHistoryTarget && (
        <Modal
          title={`Lịch sử xác minh: ${costHistoryTarget.description}`}
          wide
          onClose={() => setCostHistoryTarget(null)}
          footer={<Button type="button" tone="secondary" autoWidth onClick={() => setCostHistoryTarget(null)}>Đóng</Button>}
        >
          {costHistoryLoading ? (
            <Loading label="Đang tải lịch sử khoản chi phí…" />
          ) : costHistory.length === 0 ? (
            <Empty title="Chưa có lịch sử cập nhật cho khoản chi phí này" />
          ) : (
            <DataTable label="Lịch sử xác minh chi phí" headers={['Thời điểm', 'Thao tác', 'Giá trị thực tế', 'Chứng từ', 'Ghi chú']} compact>
              {costHistory.map(h => (
                <tr key={h.id}>
                  <td>{formatVnDateTime(h.occurredAt)}</td>
                  <td><strong>{formatCostHistoryActionVi(h.action)}</strong></td>
                  <td>{formatVnd(h.previousActualVnd)} → <strong>{formatVnd(h.newActualVnd)}</strong></td>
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
          onClose={() => { if (!busy) setGenerateOpen(false) }}
          busy={busy}
          footer={
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
              <Button type="button" tone="secondary" autoWidth disabled={busy} onClick={() => setGenerateOpen(false)}>Đóng</Button>
              <Button type="button" tone="secondary" autoWidth disabled={busy || !genCruiseId.trim()} onClick={() => void handleCheckSettlementReadiness()}>
                Kiểm tra điều kiện
              </Button>
              <Button type="button" tone="primary" autoWidth busy={busy} disabled={busy || !genReadiness?.ready} onClick={() => void handleGenerateSettlements()}>
                Lập phiếu quyết toán
              </Button>
            </div>
          }
        >
          <div style={{ display: 'grid', gap: 12 }}>
            {modalError && <Notice tone="error" title="Không thể xử lý">{modalError}</Notice>}
            {completedCruisesLoading ? (
              <Loading label="Đang tải danh sách chuyến đã hoàn thành…" />
            ) : completedCruises.length > 0 && !manualCruiseEntry ? (
              <Field htmlFor="gen-settle-cruise-select" label="Chọn chuyến đã hoàn thành *">
                <select
                  id="gen-settle-cruise-select"
                  value={genCruiseId}
                  onChange={e => { setGenCruiseId(e.target.value); setGenReadiness(null) }}
                  disabled={busy}
                >
                  <option value="">Chọn chuyến du thuyền…</option>
                  {completedCruises.map(c => (
                    <option key={c.cruiseId} value={c.cruiseId}>
                      {c.cruiseCode} — Đã hoàn thành
                    </option>
                  ))}
                </select>
              </Field>
            ) : (
              <Field htmlFor="gen-settle-cruise" label="Mã định danh chuyến đã hoàn thành *">
                <input id="gen-settle-cruise" type="text" placeholder="Nhập mã định danh chuyến…" value={genCruiseId} onChange={e => { setGenCruiseId(e.target.value); setGenReadiness(null) }} disabled={busy} />
              </Field>
            )}
            {completedCruises.length > 0 && (
              <div>
                <Button
                  type="button"
                  tone="text"
                  size="compact"
                  autoWidth
                  disabled={busy}
                  onClick={() => { setManualCruiseEntry(v => !v); setGenCruiseId(''); setGenReadiness(null) }}
                >
                  {manualCruiseEntry ? 'Quay lại chọn từ danh sách chuyến' : 'Chuyến không có trong danh sách? Nhập mã thủ công'}
                </Button>
              </div>
            )}
            {genReadiness && (
              <Notice
                tone={genReadiness.ready ? 'success' : 'warning'}
                title={genReadiness.ready ? `Chuyến ${genReadiness.cruiseCode} đã sẵn sàng lập quyết toán` : `Chuyến ${genReadiness.cruiseCode} còn điều kiện chưa hoàn tất`}
              >
                <div>Nguồn thương mại: <strong>{genReadiness.commercialSourceCount}</strong> · Nguồn đội nhân sự: <strong>{genReadiness.crewSourceCount}</strong></div>
                {genReadiness.blockingIssues.length > 0 && (
                  <ul style={{ margin: '6px 0 0', paddingLeft: 18 }}>
                    {genReadiness.blockingIssues.map((iss, idx) => <li key={idx}>{formatReadinessIssueVi(iss)}</li>)}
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
          description={`Duyệt: ${formatVnd(selectedSettlement.approvedAmountVnd)} · Đã trả: ${formatVnd(selectedSettlement.paidAmountVnd)} · Còn phải trả: ${formatVnd(selectedSettlement.outstandingAmountVnd)}`}
          onClose={() => { if (!busy) setSelectedSettlement(null) }}
          busy={busy}
          footer={
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, width: '100%' }}>
              <Button type="button" tone="secondary" autoWidth disabled={busy} onClick={() => setSelectedSettlement(null)}>Đóng</Button>
              {selectedSettlement.status === 'DRAFT' && (
                <Button type="button" tone="primary" autoWidth busy={busy} onClick={() => void handleFinalizeSettlement()}>
                  Chốt quyết toán
                </Button>
              )}
            </div>
          }
        >
          <div style={{ display: 'grid', gap: 16 }}>
            {modalError && <Notice tone="error" title="Thao tác chưa hoàn tất">{modalError}</Notice>}

            <div style={{ display: 'grid', gap: 8 }}>
              <strong>Chi tiết dòng quyết toán ({selectedSettlement.lines.length})</strong>
              <DataTable label="Dòng quyết toán" headers={['Mô tả', 'Giá trị gộp', 'Hoa hồng', 'Phải trả']} numericColumns={[1, 2, 3]} compact>
                {selectedSettlement.lines.map(l => (
                  <tr key={l.id}>
                    <td>
                      <div>{l.description}</div>
                      {l.adjustmentReason && <div style={{ fontSize: '0.78rem', color: 'var(--muted, #506777)' }}>Điều chỉnh: {l.adjustmentReason}</div>}
                    </td>
                    <td>{formatVnd(l.grossVnd)}</td>
                    <td>{formatVnd(l.commissionVnd)}</td>
                    <td><strong>{formatVnd(l.payableVnd)}</strong></td>
                  </tr>
                ))}
              </DataTable>
            </div>

            {selectedSettlement.status === 'DRAFT' && (
              <Panel title="Thêm dòng điều chỉnh trước khi chốt">
                <form style={{ display: 'grid', gap: 10 }} onSubmit={handleAddAdjustment} noValidate>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 10 }}>
                    <Field htmlFor="adj-amount" label="Số tiền điều chỉnh (VND, +/-) *">
                      <input id="adj-amount" type="text" placeholder="VD: -500.000" value={adjAmount} onChange={e => setAdjAmount(e.target.value)} disabled={busy} />
                    </Field>
                    <Field htmlFor="adj-reason" label="Lý do điều chỉnh *">
                      <input id="adj-reason" type="text" maxLength={500} value={adjReason} onChange={e => setAdjReason(e.target.value)} disabled={busy} />
                    </Field>
                  </div>
                  <div>
                    <Button type="submit" tone="secondary" size="compact" autoWidth busy={busy}>Thêm điều chỉnh</Button>
                  </div>
                </form>
              </Panel>
            )}

            <div style={{ display: 'grid', gap: 8 }}>
              <strong>Lịch sử thanh toán ({selectedSettlement.payments.length})</strong>
              {selectedSettlement.payments.length === 0 ? (
                <p style={{ margin: 0, fontSize: '0.875rem', color: 'var(--muted, #506777)' }}>Chưa có đợt thanh toán nào được ghi nhận.</p>
              ) : (
                <DataTable label="Lịch sử thanh toán quyết toán" headers={['Ngày thanh toán', 'Số tiền', 'Chứng từ', 'Ghi chú']} numericColumns={[1]} compact>
                  {selectedSettlement.payments.map(p => (
                    <tr key={p.id}>
                      <td>{formatLocalDateVn(p.paymentDate)}</td>
                      <td><strong>{formatVnd(p.amountVnd)}</strong></td>
                      <td>{p.evidenceRef ?? '—'}</td>
                      <td>{p.note ?? '—'}</td>
                    </tr>
                  ))}
                </DataTable>
              )}
            </div>

            {selectedSettlement.status !== 'DRAFT' && selectedSettlement.outstandingAmountVnd > 0 && (
              <Panel title="Ghi nhận đợt thanh toán cho đối tác">
                <form style={{ display: 'grid', gap: 10 }} onSubmit={handleRecordPayment} noValidate>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 10 }}>
                    <Field htmlFor="pay-amount" label="Số tiền thanh toán (VND) *">
                      <input id="pay-amount" type="text" inputMode="numeric" placeholder="VD: 5.000.000" value={payAmount} onChange={e => setPayAmount(e.target.value)} disabled={busy} />
                    </Field>
                    <Field htmlFor="pay-date" label="Ngày thanh toán *">
                      <CleanCoreDateInput id="pay-date" value={payDate} onChangeIso={setPayDate} disabled={busy} />
                    </Field>
                  </div>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 10 }}>
                    <Field htmlFor="pay-ref" label="Số ủy nhiệm chi / chứng từ">
                      <input id="pay-ref" type="text" maxLength={255} value={payRef} onChange={e => setPayRef(e.target.value)} disabled={busy} />
                    </Field>
                    <Field htmlFor="pay-note" label="Ghi chú">
                      <input id="pay-note" type="text" maxLength={500} value={payNote} onChange={e => setPayNote(e.target.value)} disabled={busy} />
                    </Field>
                  </div>
                  <div>
                    <Button type="submit" tone="primary" size="compact" autoWidth busy={busy}>Ghi nhận thanh toán</Button>
                  </div>
                </form>
              </Panel>
            )}
          </div>
        </Modal>
      )}

      {/* Supplier Statement Drawer */}
      {(statementLoading || statementTarget) && (
        <Modal
          variant="drawer"
          large
          title={statementTarget ? `Sao kê công nợ — ${statementTarget.supplierName}` : 'Đang tải sao kê công nợ…'}
          onClose={() => { setStatementTarget(null); setStatementLoading(false) }}
          footer={<Button type="button" tone="secondary" autoWidth onClick={() => { setStatementTarget(null); setStatementLoading(false) }}>Đóng</Button>}
        >
          {statementLoading ? (
            <Loading label="Đang tải sao kê tài chính đối tác…" />
          ) : statementTarget && (
            <div style={{ display: 'grid', gap: 14 }}>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: 10 }}>
                <div><strong>Phát sinh dịch vụ:</strong> {formatVnd(statementTarget.commercialPayableVnd)}</div>
                <div><strong>Phát sinh thuê đội:</strong> {formatVnd(statementTarget.crewRentalPayableVnd)}</div>
                <div><strong>Đã quyết toán:</strong> {formatVnd(statementTarget.approvedSettlementVnd)}</div>
                <div><strong>Đã thanh toán:</strong> {formatVnd(statementTarget.paidVnd)}</div>
                <div><strong>Còn phải trả:</strong> {formatVnd(statementTarget.outstandingVnd)}</div>
              </div>
              {statementTarget.settlements.length === 0 ? (
                <Empty title="Đối tác chưa có phiếu quyết toán nào" />
              ) : (
                <DataTable label="Phiếu quyết toán của đối tác" headers={['Mã phiếu', 'Giá trị duyệt', 'Đã trả', 'Còn nợ', 'Trạng thái']} numericColumns={[1, 2, 3]} compact>
                  {statementTarget.settlements.map(s => (
                    <tr key={s.id}>
                      <td><strong>{s.settlementCode}</strong></td>
                      <td>{formatVnd(s.approvedAmountVnd)}</td>
                      <td>{formatVnd(s.paidAmountVnd)}</td>
                      <td><strong>{formatVnd(s.outstandingAmountVnd)}</strong></td>
                      <td><Badge label={formatSettlementStatusVi(s.status).label} tone={formatSettlementStatusVi(s.status).tone} /></td>
                    </tr>
                  ))}
                </DataTable>
              )}
            </div>
          )}
        </Modal>
      )}
    </div>
  )
}
