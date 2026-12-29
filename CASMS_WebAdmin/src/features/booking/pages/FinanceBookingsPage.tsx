import { useCallback, useEffect, useId, useRef, useState, type FormEvent } from 'react'
import { CancellationQueue } from '@/shared/cancellation'
import { RefundHistory, RefundSummary } from '../components/RefundWorkspace'
import { UsdDisplayRate } from '../components/UsdDisplayRate'
import { ApiError, useReadQuery } from '@/shared/api'
import { useSessionAccess } from '@/shared/auth'
import { Badge, Button, DataTable, Empty, Field, Modal, Notice, PageHeader, Panel, Tabs } from '@/shared/ui'
import { realBookingApi } from '../api/real-booking-api'
import {
  canIssueBookingInvoice,
  classifyInvoiceRecovery,
  invoiceApi,
  latestInvoiceVersion,
  readInvoiceIntent,
  writeInvoiceIntent,
  type StoredInvoiceIntent,
} from '../api/invoice-api'
import { BookingReadState, RealBookingFrame } from '../components/RealBookingUI'
import { BookingInstallments } from '../components/BookingInstallments'
import { PaymentLedger } from '../components/PaymentLedger'
import { OnboardSettlement } from '../components/OnboardSettlement'
import { mutationOutcomeUnknown } from '@/shared/lib/mutation-outcome'
import { BookingPaymentFacts } from '../components/BookingRecord'
import { SepayReconciliationPanel } from '../components/SepayReconciliationPanel'
import { bookingMoney } from '../model/booking-presentation'
import { bookingStatusName, bookingWhen } from '../model/real-booking-view'
import styles from '../components/LiveBooking.module.css'

type WorkspaceTab = 'payments' | 'reconciliation' | 'refunds' | 'rate'

const bookingStatusTone: Record<string, 'warning' | 'success' | 'neutral'> = {
  Draft: 'warning',
  Confirmed: 'success',
  Cancelled: 'neutral',
}

export function FinanceBookingsPage() {
  const access = useSessionAccess()
  return <FinanceWorkspace key={`${access.userId}:${access.status}`} />
}

function FinanceWorkspace() {
  const access = useSessionAccess()
  const baseId = useId()
  const canBookings = access.status === 'ready' && access.canDo('BOOKING_READ')
  const canPayments = access.status === 'ready' && (access.canDo('PAYMENT_READ') || access.canDo('PAYMENT_REPORT'))
  const canRefunds = access.status === 'ready' && access.roles.includes('FINANCE_OFFICER') && access.has('PAYMENT_REFUND')
  const canRate = access.roles.includes('FINANCE_OFFICER') && access.has('PAYMENT_REPORT')

  const tabs: { id: WorkspaceTab; label: string }[] = [
    ...(canBookings || canPayments ? [{ id: 'payments' as const, label: 'Khoản thu' }] : []),
    ...(canPayments ? [{ id: 'reconciliation' as const, label: 'Đối soát VietQR / SePay' }] : []),
    ...(canRefunds ? [{ id: 'refunds' as const, label: 'Hủy chỗ và hoàn tiền' }] : []),
    ...(canRate ? [{ id: 'rate' as const, label: 'Tỷ giá USD tham khảo' }] : []),
  ]
  const [requestedTab, setRequestedTab] = useState<WorkspaceTab>('payments')
  const activeTab: WorkspaceTab = tabs.some(tab => tab.id === requestedTab) ? requestedTab : (tabs[0]?.id ?? 'payments')

  const [page, setPage] = useState(0)
  const [documentRevision, setDocumentRevision] = useState(0)
  const [selected, setSelected] = useState<{ id: string; reference: string; currency: string; cruiseName?: string; status?: string; fareAmount?: number | null } | null>(null)
  const [bookingId, setBookingId] = useState(''), [error, setError] = useState(''), [lookupBusy, setLookupBusy] = useState(false)
  const list = useReadQuery(`finance-bookings:${access.userId}:${canBookings}:${page}`, useCallback(signal => canBookings ? realBookingApi.list(page, undefined, undefined, signal) : Promise.resolve(null), [canBookings, page]))
  const selectedId = selected?.id ?? ''
  const selectedHeading = useRef<HTMLHeadingElement>(null)
  useEffect(() => {
    if (selectedId && activeTab === 'payments') selectedHeading.current?.focus()
  }, [selectedId, activeTab])
  const detail = useReadQuery(`finance-schedule:${access.userId}:${canBookings}:${selectedId}`, useCallback(signal => canBookings && selectedId ? realBookingApi.get(selectedId, signal) : Promise.resolve(null), [canBookings, selectedId]))

  function selectBooking(target: { id: string; reference: string; currency: string; cruiseName?: string; status?: string; fareAmount?: number | null }) {
    setSelected(target)
    setError('')
    setRequestedTab('payments')
  }

  async function openLedger(event: FormEvent) {
    event.preventDefault()
    if (!canPayments || lookupBusy) return
    const queryText = bookingId.trim()
    if (!queryText) {
      setError('Nhập mã đặt chỗ để tra cứu khoản thu.')
      return
    }
    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(queryText)
    const known = list.data?.content.find(row =>
      row.bookingId.toLowerCase() === queryText.toLowerCase()
      || row.bookingReference.toLowerCase() === queryText.toLowerCase()
    )
    if (known) {
      selectBooking({
        id: known.bookingId,
        reference: known.bookingReference,
        currency: known.currency ?? '',
        cruiseName: known.cruiseName,
        status: known.bookingStatus,
        fareAmount: known.agreedFareAmount,
      })
      return
    }
    if (!isUuid && canBookings) {
      setLookupBusy(true)
      setError('')
      try {
        const normalized = queryText.toLowerCase()
        const maxPages = Math.max(1, list.data?.totalPages ?? 1)
        const pagesToFetch = Array.from({ length: maxPages }, (_, idx) => idx).filter(p => !(p === page && list.data))
        const results = await Promise.all(
          pagesToFetch.map(p => realBookingApi.list(p, undefined, undefined)),
        )
        const exact = results.flatMap(r => r.content).find(row =>
          row.bookingReference.toLowerCase() === normalized
          || row.bookingId.toLowerCase() === normalized,
        )
        if (exact) {
          selectBooking({
            id: exact.bookingId,
            reference: exact.bookingReference,
            currency: exact.currency ?? '',
            cruiseName: exact.cruiseName,
            status: exact.bookingStatus,
            fareAmount: exact.agreedFareAmount,
          })
          return
        }
        setError(`Không tìm thấy đặt chỗ với mã “${queryText}”. Kiểm tra lại mã đặt chỗ hoặc chọn trực tiếp từ danh sách bên dưới.`)
      } catch (reason) {
        setError(reason instanceof Error ? reason.message : 'Chưa tra cứu được đặt chỗ. Vui lòng thử lại.')
      } finally {
        setLookupBusy(false)
      }
      return
    }
    if (!isUuid) {
      setError('Nhập mã đặt chỗ chính xác hoặc ID đặt chỗ hợp lệ.')
      return
    }
    selectBooking({
      id: queryText,
      reference: 'Đặt chỗ được tra cứu',
      currency: '',
    })
  }

  const activeCurrency = detail.data?.currency ?? selected?.currency ?? ''
  const activeReference = detail.data?.bookingReference ?? selected?.reference ?? ''
  const activeCruiseName = detail.data?.cruiseName ?? selected?.cruiseName
  const activeStatus = detail.data?.bookingStatus ?? selected?.status

  return <RealBookingFrame>
    <PageHeader title="Thu tiền và đối soát" />

    {!canBookings && <Notice title="Danh sách đặt chỗ chưa khả dụng">
      {access.status === 'loading' ? 'Đang kiểm tra quyền truy cập…' : 'Tài khoản cần quyền xem đặt chỗ để mở danh sách và hợp đồng.'}
    </Notice>}

    <div className={styles.financeWorkbench}>
      {tabs.length > 1 && <Tabs id={baseId} label="Khu vực nghiệp vụ tài chính" value={activeTab}
        items={tabs.map(tab => ({ key: tab.id, label: tab.label }))} onChange={setRequestedTab} />}

      {(canBookings || canPayments) && activeTab === 'payments' && <div
        id={`${baseId}-panel-payments`}
        role={tabs.length > 1 ? 'tabpanel' : undefined}
        aria-labelledby={tabs.length > 1 ? `${baseId}-tab-payments` : undefined}
        className={styles.financeTabPanel}
      >
        {canPayments && !selected && <section className={styles.financeSearch} aria-label="Tra cứu khoản thu">
          <form className={styles.financeQuickLookupForm} noValidate onSubmit={event => void openLedger(event)}>
            <Field htmlFor="finance-booking-id" label="Mã đặt chỗ *" error={error || undefined}>
              <input id="finance-booking-id" required placeholder="Nhập mã đặt chỗ" value={bookingId} disabled={lookupBusy} onChange={event => { setBookingId(event.target.value); if (error) setError('') }} />
            </Field>
            <div className={styles.financeQuickLookupAction}>
              <Button type="submit" autoWidth busy={lookupBusy}>{lookupBusy ? 'Đang tìm…' : 'Mở khoản thu'}</Button>
            </div>
          </form>
        </section>}

        {selected && <section id="finance-selected-ledger" className={styles.financeDetailShell} aria-label={`Tài chính ${activeReference}`}>
          <div className={styles.financeDetailHeader}>
            <div className={styles.financeDetailIdentity}>
              <div className={styles.financeDetailTitleRow}>
                <h2 ref={selectedHeading} tabIndex={-1} className={styles.financeDetailHeading}>{activeReference}</h2>
                {activeStatus && <Badge label={bookingStatusName[activeStatus] ?? activeStatus} tone={bookingStatusTone[activeStatus] ?? 'neutral'} />}
              </div>
              <p className={styles.financeDetailMeta}>
                {activeCruiseName && <span>Chuyến: <strong>{activeCruiseName}</strong></span>}
              </p>
            </div>
            <div className={styles.formActions}>
              <Button tone="secondary" size="compact" autoWidth onClick={() => setSelected(null)}>Về danh sách khoản thu</Button>
            </div>
          </div>

          <BookingReadState {...detail} />
          {detail.data && <BookingPaymentFacts booking={detail.data} />}
          <div className={styles.financeDetailGrid}>
            <div className={styles.financeDetailMain}>
              <PaymentLedger
                key={selected.id}
                bookingId={selected.id}
                currency={activeCurrency}
                bookingStatus={detail.data?.bookingStatus ?? activeStatus}
                holdExpiresAt={detail.data?.holdExpiresAt}
                bookingTotalPaid={detail.data?.totalPaidAmount}
                bookingOutstanding={detail.data?.collectibleOutstanding}
                onChanged={() => { detail.retry(); list.retry() }}
              />
            </div>
            {canBookings && <div className={styles.financeDetailSide}>
              <Panel title="Lịch thanh toán hợp đồng">
                {detail.data && <BookingInstallments booking={detail.data} />}
                {detail.error instanceof ApiError && detail.error.status === 403 && <Notice title="Chưa truy cập được hợp đồng" tone="warning">Tài khoản chưa được phép đọc chi tiết đặt chỗ này. Bạn vẫn có thể tra cứu khoản thu bằng quyền thanh toán của mình.</Notice>}
              </Panel>
            </div>}
          </div>
          <div className={styles.financeDetailMain}>
            <BookingInvoiceSettlementPanel
              key={selected.id + '-invoice-' + documentRevision}
              bookingId={selected.id}
              bookingReference={activeReference}
              bookingStatus={detail.data?.bookingStatus}
              bookingFresh={Boolean(detail.data) && !detail.loading && !detail.error && !detail.stale}
              amount={detail.data?.agreedFareAmount}
              currency={detail.data?.currency ?? activeCurrency}
            />
            <OnboardSettlement key={selected.id + '-settlement'} bookingId={selected.id} />
            <RefundHistory
              key={selected.id + '-refunds'}
              bookingId={selected.id}
              bookingStatus={detail.data?.bookingStatus}
              cancellationReason={detail.data?.cancellationReason}
              grossCollectedAmount={detail.data?.grossCollectedAmount ?? detail.data?.totalPaidAmount}
              onChanged={() => { setDocumentRevision(value => value + 1); detail.retry() }}
            />
          </div>
        </section>}

        {canBookings && !selected && <section className={styles.financeTabPanel} aria-label="Đặt chỗ và khoản thu">
          <BookingReadState {...list} />
          {list.data && <>
            {!list.data.content.length ? <Empty title="Chưa có đặt chỗ" /> : <DataTable label="Đặt chỗ và giá vé" numericColumns={[3]} headers={['Mã đặt chỗ', 'Tên chuyến', 'Trạng thái', 'Tổng giá vé', 'Thao tác']}>
              {list.data.content.map(item => {
                const isSelected = selectedId === item.bookingId
                return <tr key={item.bookingId} className={isSelected ? styles.selectedRow : undefined}>
                  <td className={styles.monoCode}>{item.bookingReference}</td>
                  <td>
                    {item.cruiseName}
                    {item.departureDatetime && <small>Khởi hành: {bookingWhen(item.departureDatetime)}</small>}
                  </td>
                  <td><Badge label={bookingStatusName[item.bookingStatus] ?? item.bookingStatus} tone={bookingStatusTone[item.bookingStatus] ?? 'neutral'} /></td>
                  <td className={styles.numericCell}>{item.agreedFareAmount != null && item.currency ? bookingMoney(item.agreedFareAmount, item.currency) : 'Chưa có'}</td>
                  <td>
                    <Button
                      tone="secondary"
                      size="compact"
                      autoWidth
                      aria-controls="finance-selected-ledger"
                      aria-expanded={isSelected}
                      onClick={() => selectBooking({
                        id: item.bookingId,
                        reference: item.bookingReference,
                        currency: item.currency ?? '',
                        cruiseName: item.cruiseName,
                        status: item.bookingStatus,
                        fareAmount: item.agreedFareAmount,
                      })}
                    >{isSelected ? 'Đang mở' : 'Mở hồ sơ'}</Button>
                  </td>
                </tr>
              })}
            </DataTable>}
            <div className={styles.financePagination}>
              <Button tone="secondary" size="compact" autoWidth disabled={page === 0} onClick={() => setPage(value => value - 1)}>Trang trước</Button>
              <span>Trang {page + 1} / {Math.max(1, list.data.totalPages)}</span>
              <Button tone="secondary" size="compact" autoWidth disabled={page + 1 >= list.data.totalPages} onClick={() => setPage(value => value + 1)}>Trang sau</Button>
            </div>
          </>}
        </section>}
      </div>}

      {canPayments && activeTab === 'reconciliation' && <div
        id={`${baseId}-panel-reconciliation`}
        role={tabs.length > 1 ? 'tabpanel' : undefined}
        aria-labelledby={tabs.length > 1 ? `${baseId}-tab-reconciliation` : undefined}
        className={styles.financeTabPanel}
      >
        <SepayReconciliationPanel
          onInspectBooking={targetId => {
            const known = list.data?.content.find(row => row.bookingId.toLowerCase() === targetId.toLowerCase())
            selectBooking({
              id: targetId,
              reference: known?.bookingReference ?? 'Đặt chỗ từ đối soát SePay',
              currency: known?.currency ?? '',
              cruiseName: known?.cruiseName,
              status: known?.bookingStatus,
              fareAmount: known?.agreedFareAmount,
            })
            setBookingId(targetId)
          }}
          onMutated={() => {
            detail.retry()
            list.retry()
          }}
        />
      </div>}

      {canRefunds && activeTab === 'refunds' && <div
        id={`${baseId}-panel-refunds`}
        role={tabs.length > 1 ? 'tabpanel' : undefined}
        aria-labelledby={tabs.length > 1 ? `${baseId}-tab-refunds` : undefined}
        className={styles.financeTabPanel}
      >
        <CancellationQueue onInspectBooking={canPayments ? (targetId => {
          const known = list.data?.content.find(row => row.bookingId.toLowerCase() === targetId.toLowerCase())
          selectBooking({
            id: targetId,
            reference: known?.bookingReference ?? 'Đặt chỗ từ yêu cầu hủy',
            currency: known?.currency ?? '',
            cruiseName: known?.cruiseName,
            status: known?.bookingStatus,
            fareAmount: known?.agreedFareAmount,
          })
          setBookingId(targetId)
        }) : undefined} />
        <RefundSummary />
      </div>}

      {canRate && activeTab === 'rate' && <div
        id={`${baseId}-panel-rate`}
        role={tabs.length > 1 ? 'tabpanel' : undefined}
        aria-labelledby={tabs.length > 1 ? `${baseId}-tab-rate` : undefined}
        className={styles.financeTabPanel}
      >
        <UsdDisplayRate />
      </div>}
    </div>
  </RealBookingFrame>
}

const invoiceStatusLabels: Record<string, string> = {
  Draft: 'Bản nháp',
  Issued: 'Đã phát hành',
  Superseded: 'Đã thay thế',
  Voided: 'Đã hủy hiệu lực',
}

const invoiceTypeLabels: Record<string, string> = {
  BookingInvoice: 'Hóa đơn đặt chỗ',
  PreliminaryFolio: 'Bảng kê tạm tính',
  FinalStatement: 'Bảng quyết toán',
  AdjustmentStatement: 'Chứng từ điều chỉnh',
}

function BookingInvoiceSettlementPanel({
  bookingId,
  bookingReference,
  bookingStatus,
  bookingFresh,
  amount,
  currency,
}: {
  bookingId: string
  bookingReference: string
  bookingStatus?: string | null
  bookingFresh: boolean
  amount?: number
  currency: string
}) {
  const access = useSessionAccess()
  const isFinance = access.status === 'ready'
    && !access.roles.includes('PASSENGER')
    && (access.roles.includes('FINANCE_OFFICER') || access.roles.includes('ADMIN'))
  const canReadInvoices = isFinance && (access.has('PAYMENT_READ') || access.has('INVOICE_GENERATE'))
  const canGenerateInvoice = isFinance && (access.has('INVOICE_GENERATE') || access.has('PAYMENT_PROCESS'))
  const invoices = useReadQuery(
    `finance-invoices:${access.userId}:${bookingId}:${canReadInvoices}`,
    useCallback(
      (signal: AbortSignal) => (canReadInvoices ? invoiceApi.listForBooking(bookingId, signal) : Promise.resolve(null)),
      [canReadInvoices, bookingId],
    ),
  )
  const [busy, setBusy] = useState<'invoice' | null>(null)
  const lock = useRef(false)
  const [expandedInvoice, setExpandedInvoice] = useState<string | null>(null)
  const [issuing, setIssuing] = useState(false)
  const actorId = access.userId ?? ''
  const recoveryKey = `invoice-pending:${actorId}:${bookingId}`
  const [intentState, setIntentState] = useState<{ scope: string; value: StoredInvoiceIntent | null }>(() => ({
    scope: recoveryKey,
    value: actorId ? readInvoiceIntent(recoveryKey, bookingId, actorId) : null,
  }))
  const storedIntent = intentState.scope === recoveryKey
    ? intentState.value
    : (actorId ? readInvoiceIntent(recoveryKey, bookingId, actorId) : null)
  const setStoredIntent = (value: StoredInvoiceIntent | null) => setIntentState({ scope: recoveryKey, value })

  const latestVersion = invoices.data ? latestInvoiceVersion(invoices.data) : 0
  const inspectedInvoice = invoices.data?.find(invoice => invoice.invoiceId === expandedInvoice)
  const [feedback, setFeedback] = useState<{ tone: 'success' | 'error' | 'warning'; message: string } | null>(null)

  if (!canReadInvoices && !canGenerateInvoice) return null

  const issuanceEligible = canIssueBookingInvoice({
    isFinance,
    canReadInvoices,
    canGenerateInvoice,
    bookingStatus,
    bookingFresh,
    invoicesData: invoices.data,
    invoicesLoading: invoices.loading,
    invoicesError: Boolean(invoices.error),
    invoicesStale: invoices.stale,
    hasUnknownIntent: Boolean(storedIntent),
  })

  const recoveryOutcome = storedIntent && invoices.data && !invoices.loading && !invoices.error && !invoices.stale
    ? classifyInvoiceRecovery(storedIntent, invoices.data)
    : null

  async function generateInvoice() {
    if (lock.current || !issuanceEligible || !actorId) return
    const expectedVersion = latestVersion
    const intent: StoredInvoiceIntent = {
      actorId,
      bookingId,
      expectedVersion,
      state: 'pending',
      createdAt: Date.now(),
    }
    if (!writeInvoiceIntent(recoveryKey, intent)) {
      setFeedback({
        tone: 'error',
        message: 'Không lưu được trạng thái chống trùng phát hành trên trình duyệt; yêu cầu phát hành chưa được gửi.',
      })
      return
    }
    lock.current = true
    setBusy('invoice')
    setFeedback(null)
    setStoredIntent(intent)
    try {
      const created = await invoiceApi.generateBookingInvoice(bookingId, expectedVersion)
      const verifiedList = await invoiceApi.listForBooking(bookingId)
      const persisted = verifiedList.find(item => item.invoiceId === created.invoiceId)
      if (!persisted) {
        const unknownIntent: StoredInvoiceIntent = { ...intent, state: 'unknown' }
        writeInvoiceIntent(recoveryKey, unknownIntent)
        setStoredIntent(unknownIntent)
        setIssuing(false)
        setFeedback({
          tone: 'warning',
          message: 'Đã nhận phản hồi nhưng chưa thấy chứng từ mới trong danh sách đối chiếu. Vui lòng tải lại để kiểm tra trước khi phát hành tiếp.',
        })
        invoices.retry()
        return
      }
      writeInvoiceIntent(recoveryKey, null)
      setStoredIntent(null)
      setFeedback({
        tone: 'success',
        message: `Đã phát hành chứng từ ${created.invoiceReference} (Phiên bản ${created.versionNo}). Chứng từ mới không đồng nghĩa đã xác nhận thanh toán.`,
      })
      setIssuing(false)
      invoices.retry()
    } catch (err) {
      if (mutationOutcomeUnknown(err)) {
        const unknownIntent: StoredInvoiceIntent = { ...intent, state: 'unknown' }
        writeInvoiceIntent(recoveryKey, unknownIntent)
        setStoredIntent(unknownIntent)
        setIssuing(false)
        setFeedback({
          tone: 'warning',
          message: 'Chưa xác nhận được kết quả phát hành do kết nối gián đoạn. Không tự gửi lại; hãy tải lại danh sách để đối chiếu.',
        })
      } else {
        writeInvoiceIntent(recoveryKey, null)
        setStoredIntent(null)
        if (err instanceof ApiError && (err.status === 409 || err.code === 'INVOICE_VERSION_CHANGED')) {
          setIssuing(false)
          invoices.retry()
          setFeedback({
            tone: 'error',
            message: err.code === 'INVOICE_VERSION_CHANGED'
              ? 'Đã có phiên bản hóa đơn mới hơn trên hệ thống. Danh sách đã được tải lại — vui lòng đối chiếu trước khi phát hành tiếp.'
              : err.message,
          })
        } else {
          setFeedback({ tone: 'error', message: err instanceof Error ? err.message : 'Chưa phát hành được hóa đơn.' })
        }
      }
    } finally {
      lock.current = false
      setBusy(null)
    }
  }

  function acknowledgeRecovery() {
    if (!writeInvoiceIntent(recoveryKey, null)) {
      setFeedback({ tone: 'error', message: 'Chưa xóa được trạng thái đối chiếu trên trình duyệt.' })
      return
    }
    setStoredIntent(null)
    setIssuing(false)
    setFeedback({
      tone: 'warning',
      message: 'Đã ghi nhận bạn đã kiểm tra danh sách chứng từ hiện tại. Không tự phát hành lại nếu chứng từ phù hợp đã tồn tại.',
    })
  }

  return (
    <Panel id="finance-booking-invoices" title="Hóa đơn đặt chỗ">
      <div className={styles.formActions}>
        {canGenerateInvoice && (
          <Button
            size="compact"
            autoWidth
            busy={busy === 'invoice'}
            disabled={!issuanceEligible || busy !== null}
            onClick={() => { setFeedback(null); setIssuing(true) }}
          >
            {invoices.data?.length ? 'Phát hành phiên bản hóa đơn mới' : 'Xuất hóa đơn đặt chỗ'}
          </Button>
        )}
      </div>
      {canGenerateInvoice && !canReadInvoices && (
        <Notice tone="warning" title="Thiếu quyền đọc phiên bản hóa đơn hiện tại">
          Không thể xác minh phiên bản hóa đơn hiện hành nên thao tác phát hành mới đang bị khóa an toàn (không mặc định phiên bản 0).
        </Notice>
      )}
      {canGenerateInvoice && canReadInvoices && bookingFresh && bookingStatus !== 'Confirmed' && (
        <Notice tone="info" title="Chưa đủ điều kiện phát hành hóa đơn đặt chỗ">
          Chỉ được phát hành hóa đơn đặt chỗ khi đặt chỗ ở trạng thái <strong>Đã xác nhận</strong> (hiện tại: {bookingStatus ? bookingStatusName[bookingStatus] ?? bookingStatus : 'chưa xác định'}).
        </Notice>
      )}
      {storedIntent && (
        <Notice tone="warning" title="Chưa xác nhận được kết quả phát hành trước đó">
          <p>
            Không tự gửi lại yêu cầu phát hành. Hệ thống hiện chưa lưu thông tin người lập trên chứng từ để tự phân biệt thao tác của bạn với thao tác đồng thời khác — vui lòng tải lại và kiểm tra chứng từ cụ thể bên dưới.
          </p>
          {recoveryOutcome?.kind === 'new-booking-invoice' && (
            <p>
              Phát hiện chứng từ mới <strong>{recoveryOutcome.newest.invoiceReference}</strong> (Phiên bản {recoveryOutcome.newest.versionNo}, Hóa đơn đặt chỗ). Hãy kiểm tra chi tiết trước khi mở khóa.
            </p>
          )}
          {recoveryOutcome?.kind === 'new-adjustment-statement' && (
            <p>
              Phát hiện chứng từ điều chỉnh mới <strong>{recoveryOutcome.newest.invoiceReference}</strong> (Phiên bản {recoveryOutcome.newest.versionNo}, phát sinh từ hoàn tiền). Không tự kết luận thao tác phát hành hóa đơn trước đó đã thành công.
            </p>
          )}
          {recoveryOutcome?.kind === 'multiple-new-documents' && (
            <p>
              Phát hiện {recoveryOutcome.newer.length} chứng từ mới sau phiên bản {storedIntent.expectedVersion}. Vui lòng đối chiếu toàn bộ danh sách trước khi tiếp tục.
            </p>
          )}
          {recoveryOutcome?.kind === 'no-new-document' && (
            <p>
              Chưa thấy chứng từ nào mới hơn phiên bản {Math.max(storedIntent.expectedVersion, 0)} trong danh sách hiện tại.
            </p>
          )}
          <div className={styles.actions}>
            <Button tone="secondary" size="compact" autoWidth disabled={Boolean(busy)} onClick={invoices.retry}>
              Tải lại danh sách chứng từ
            </Button>
            {recoveryOutcome && (
              <Button tone="secondary" size="compact" autoWidth disabled={Boolean(busy)} onClick={acknowledgeRecovery}>
                Tôi đã kiểm tra chứng từ hiện tại
              </Button>
            )}
          </div>
        </Notice>
      )}
      {feedback && (
        <Notice
          title={feedback.tone === 'success' ? 'Đã cập nhật' : feedback.tone === 'warning' ? 'Cần đối chiếu' : 'Chưa thể thực hiện'}
          tone={feedback.tone}
        >
          {feedback.message}
        </Notice>
      )}
      {invoices.loading && <p role="status">Đang tải danh sách hóa đơn…</p>}
      {invoices.error && (
        <Notice title="Chưa tải được danh sách hóa đơn" tone="error">
          <Button tone="secondary" size="compact" autoWidth onClick={invoices.retry}>Tải lại</Button>
        </Notice>
      )}
      {invoices.data && (invoices.data.length > 0 ? (
        <DataTable
          label="Hóa đơn của đặt chỗ"
          numericColumns={[3, 4]}
          headers={['Số chứng từ', 'Loại chứng từ', 'Trạng thái', 'Tổng snapshot', 'Giá trị ròng', 'Ngày phát hành', 'Chi tiết']}
        >
          {invoices.data.map(inv => {
            const statusLabel = invoiceStatusLabels[inv.status] ?? 'Chưa xác định'
            const statusTone = inv.status === 'Issued' ? 'success' : inv.status === 'Draft' ? 'warning' : 'neutral'
            return (
              <tr key={inv.invoiceId}>
                <td className={styles.monoCode}>
                  {inv.invoiceReference}
                  <small>Phiên bản {inv.versionNo}</small>
                </td>
                <td>{invoiceTypeLabels[inv.documentType] ?? 'Chưa xác định'}</td>
                <td><Badge label={statusLabel} tone={statusTone} /></td>
                <td className={styles.numericCell}>{bookingMoney(inv.snapshotTotalAmount, inv.currency)}</td>
                <td className={styles.numericCell}>{bookingMoney(inv.snapshotNetAmountDue, inv.currency)}</td>
                <td>{bookingWhen(inv.issuedAt)}</td>
                <td>
                  <Button
                    tone="secondary"
                    size="compact"
                    autoWidth
                    aria-expanded={expandedInvoice === inv.invoiceId}
                    onClick={() => setExpandedInvoice(expandedInvoice === inv.invoiceId ? null : inv.invoiceId)}
                  >
                    {expandedInvoice === inv.invoiceId ? 'Đóng chi tiết' : 'Xem chứng từ'}
                  </Button>
                </td>
              </tr>
            )
          })}
        </DataTable>
      ) : (
        <p className={styles.helper}>Chưa có hóa đơn nào được phát hành cho đặt chỗ này.</p>
      ))}
      {inspectedInvoice && (
        <section aria-label={`Nội dung ${inspectedInvoice.invoiceReference}`}>
          <h3>
            {inspectedInvoice.invoiceReference} · {invoiceTypeLabels[inspectedInvoice.documentType]} · Phiên bản {inspectedInvoice.versionNo}
          </h3>
          {inspectedInvoice.documentReference && (
            <p className={styles.helper}>Mã tham chiếu chứng từ: {inspectedInvoice.documentReference}</p>
          )}
          {inspectedInvoice.lines.length ? (
            <DataTable label="Chi tiết chứng từ" numericColumns={[1, 2, 3, 4]} headers={['Nội dung', 'Số lượng', 'Trước thuế', 'Thuế', 'Thành tiền']}>
              {inspectedInvoice.lines.map(line => (
                <tr key={line.invoiceLineId}>
                  <td>{line.descriptionSnapshot}</td>
                  <td className={styles.numericCell}>{line.quantitySnapshot}</td>
                  <td className={styles.numericCell}>{bookingMoney(line.baseAmountSnapshot, inspectedInvoice.currency)}</td>
                  <td className={styles.numericCell}>{bookingMoney(line.taxAmountSnapshot, inspectedInvoice.currency)}</td>
                  <td className={styles.numericCell}>{bookingMoney(line.totalAmountSnapshot, inspectedInvoice.currency)}</td>
                </tr>
              ))}
            </DataTable>
          ) : (
            <p>Chứng từ chưa có chi tiết khoản mục.</p>
          )}
        </section>
      )}
      {issuing && !storedIntent && (
        <Modal
          title={invoices.data?.length ? 'Phát hành phiên bản hóa đơn mới' : 'Phát hành hóa đơn đặt chỗ'}
          busy={busy !== null}
          onClose={() => { if (!busy) setIssuing(false) }}
          footer={
            <>
              <Button tone="secondary" disabled={Boolean(busy)} onClick={() => setIssuing(false)}>Quay lại</Button>
              <Button busy={Boolean(busy)} disabled={!issuanceEligible} onClick={() => void generateInvoice()}>
                Phát hành chứng từ (If-Match v{latestVersion})
              </Button>
            </>
          }
        >
          <p><strong>{bookingReference}</strong>{amount != null && currency ? ` · ${bookingMoney(amount, currency)}` : ''}</p>
          <p>Hệ thống phát hành chứng từ theo giá trị đặt chỗ đang được lưu. Chứng từ mới không xác nhận đã thu tiền và không phải hóa đơn VAT doanh nghiệp.</p>
          {!!invoices.data?.length && <p>Hóa đơn hiện có được giữ trong lịch sử; thao tác này lập thêm phiên bản mới.</p>}
          {feedback?.tone === 'error' && <Notice tone="error" title="Chưa phát hành được hóa đơn">{feedback.message}</Notice>}
        </Modal>
      )}
    </Panel>
  )
}
