import { useCallback, useEffect, useRef, useState } from 'react'
import { useSessionAccess } from '@/shared/auth'
import { useReadQuery } from '@/shared/api'
import { Button, DataTable, Modal, Notice, Panel, RecordFacts } from '@/shared/ui'
import { mutationOutcomeUnknown } from '@/shared/lib/mutation-outcome'
import { settlementApi } from '../api/settlement-api'
import { BookingReadState } from './RealBookingUI'
import { bookingMoney } from '../model/booking-presentation'
import { bookingWhen } from '../model/real-booking-view'
import styles from './LiveBooking.module.css'

const states: Record<string, string> = { Pending: 'Chờ xử lý quyết toán', PaymentRequired: 'Cần thanh toán quyết toán', PartiallyPaid: 'Đã thanh toán một phần', Processing: 'Đang xử lý quyết toán', Completed: 'Đã hoàn thành quyết toán', Settled: 'Đã quyết toán', Disputed: 'Có khoản chi đang tranh chấp', Failed: 'Quyết toán chưa thành công' }
function money(value: number | string, currency: string) {
  if (typeof value === 'number') return bookingMoney(value, currency)
  // Format decimal source text without using floating-point arithmetic.
  const match = /^(-?)(\d+)(?:\.(\d+))?$/.exec(value)
  return match ? `${match[1]}${match[2].replace(/\B(?=(\d{3})+(?!\d))/g, '.')}${match[3] ? ',' + match[3] : ''} ${currency}` : 'Chưa đọc được số tiền'
}
export function OnboardSettlement({ bookingId }: { bookingId: string }) {
  const access = useSessionAccess()
  return <SettlementContent key={JSON.stringify([access.userId, bookingId, access.status, access.roles, access.permissions])} bookingId={bookingId} />
}

function SettlementContent({ bookingId }: { bookingId: string }) {
  const access = useSessionAccess()
  const allowed = access.status === 'ready' && access.roles.includes('FINANCE_OFFICER') && !access.roles.includes('PASSENGER') && access.has('SETTLEMENT_PROCESS')
  const query = useReadQuery(`onboard-settlement:${access.userId}:${bookingId}:${allowed}`, useCallback(async signal => {
    if (!allowed) return null
    const account = await settlementApi.account(bookingId, signal)
    if (!account) return null
    const statement = await settlementApi.current(account.onboardAccountId, signal)
    return { account, statement, folio: statement ? null : await settlementApi.folio(account, signal) }
  }, [allowed, bookingId]))
  const recoveryKey = `settlement-pending:${access.userId}:${bookingId}`
  const [confirm, setConfirm] = useState(false), [busy, setBusy] = useState(false), [error, setError] = useState('')
  const [unknown, setUnknown] = useState(() => { try { return Boolean(sessionStorage.getItem(recoveryKey)) } catch { return true } })
  const [expectedSettlementId, setExpectedSettlementId] = useState<string | null>(() => {
    try {
      const value = JSON.parse(sessionStorage.getItem(recoveryKey) ?? 'null')
      return typeof value?.settlementId === 'string' ? value.settlementId : null
    } catch { return null }
  })
  const lock = useRef(false)
  const active = useRef(true)
  useEffect(() => { active.current = true; return () => { active.current = false } }, [])
  const [notice, setNotice] = useState('')
  const fresh = !query.stale && !query.loading && !query.refreshing && !query.error
  // Only a POST-confirmed settlement ID can attribute this readback to our operation.
  useEffect(() => {
    if (!fresh || !query.data?.statement || query.data.statement.settlementId !== expectedSettlementId) return
    try {
      const saved = JSON.parse(sessionStorage.getItem(recoveryKey) ?? 'null')
      if (saved?.accountId === query.data.account.onboardAccountId && saved?.settlementId === expectedSettlementId) sessionStorage.removeItem(recoveryKey)
    } catch { /* A legacy/uncertain reference must remain locked for manual reconciliation. */ }
  }, [fresh, query.data, recoveryKey, expectedSettlementId])
  if (!allowed) return null
  const data = query.data, statement = data?.statement, folio = data?.folio
  async function initiate() {
    if (!data || statement || lock.current || unknown || !fresh || data.account.accountStatus === 'CLOSED' || data.account.settlementStatus !== null) return
    lock.current = true; setBusy(true); setError(''); setNotice('')
    try {
      try { sessionStorage.setItem(recoveryKey, data.account.onboardAccountId) }
      catch { setUnknown(true); setError('Chưa lưu được tham chiếu thao tác. Chưa gửi yêu cầu lập quyết toán.'); return }
      const created = await settlementApi.initiate(data.account)
      // Preserve exact confirmed identity even if this view was left while the POST was pending.
      try { sessionStorage.setItem(recoveryKey, JSON.stringify({ accountId: data.account.onboardAccountId, settlementId: created.settlementId })) } catch { /* The original pending account reference remains conservative. */ }
      if (!active.current) return
      setExpectedSettlementId(created.settlementId)
      setUnknown(true); setConfirm(false)
      setNotice('Đã ghi nhận yêu cầu lập quyết toán. Cần đọc lại bảng quyết toán để xác minh dữ liệu mới nhất; không gửi lại yêu cầu.')
      query.retry()
    }
    catch (reason) {
      if (!active.current) return
      const unresolved = mutationOutcomeUnknown(reason)
      setUnknown(unresolved)
      if (!unresolved) { try { sessionStorage.removeItem(recoveryKey) } catch { setUnknown(true) } }
      setError(unresolved ? 'Kết quả lập quyết toán chưa xác định. Kiểm tra lại bảng quyết toán hoặc liên hệ bộ phận tài chính; không gửi lại yêu cầu.' : reason instanceof Error ? reason.message : 'Chưa lập được quyết toán.')
    }
    finally { lock.current = false; if (active.current) setBusy(false) }
  }
  return <Panel title="Chi tiêu trên tàu và quyết toán">
    <BookingReadState {...query} error={query.error ? new Error('Chưa tải lại được dữ liệu chi tiêu. Dữ liệu đang hiển thị có thể chưa cập nhật. Hãy kiểm tra lại quyết toán; không gửi lại thao tác vừa thực hiện.') : null} />
    {query.refreshing && <p role="status">Đang tải lại dữ liệu chi tiêu; thông tin hiện có có thể chưa cập nhật.</p>}
    {notice && !statement && <Notice tone="info" title="Yêu cầu đã được ghi nhận">{notice}</Notice>}
    {!query.loading && !query.error && !data && <p>Đặt chỗ chưa có tài khoản chi tiêu trên tàu để quyết toán.</p>}
    {query.error && <Button tone="secondary" onClick={query.retry}>Tải lại tài khoản chi tiêu</Button>}
    {data && <>
      <RecordFacts entries={[
        ['Tài khoản chi tiêu', ({ PENDING_ACTIVATION: 'Chờ kích hoạt', ACTIVE: 'Đang hoạt động', POSTING_BLOCKED: 'Đã chặn ghi chi phí mới', CLOSED: 'Đã đóng', SUSPENDED: 'Tạm ngưng' } as Record<string, string>)[statement?.accountStatus ?? data.account.accountStatus] ?? 'Chưa xác định'],
        ['Tiền tệ quyết toán', data.account.currency],
        ['Quyết toán', statement ? states[statement.settlementStatus] ?? 'Đã lập bảng quyết toán' : fresh ? 'Chưa lập bảng quyết toán' : 'Chưa xác minh được trạng thái mới nhất'],
      ]} />
      {folio && <>
        <RecordFacts entries={[
          ['Tổng chi phí', money(folio.balance.totalCharges, folio.balance.baseCurrency)],
          ['Khoản hoàn / hoàn tác', money(folio.balance.totalRefunds, folio.balance.baseCurrency)],
          ['Đã thanh toán', money(folio.balance.totalPayments, folio.balance.baseCurrency)],
          ['Còn phải thu', money(folio.balance.outstandingBalance, folio.balance.baseCurrency)],
        ]} />
        {folio.transactions.length === 0 ? <p>Tài khoản chưa có giao dịch chi tiêu trên tàu.</p> : <DataTable label="Lịch sử chi tiêu trên tàu" headers={['Nội dung', 'Trạng thái', 'Thời gian', 'Số tiền']}>
          {folio.transactions.map(item => <tr key={item.transactionId}>
            <td>{item.description || 'Giao dịch chi tiêu trên tàu'}{['REVERSAL', 'VOID'].includes(item.transactionType) && <small> · Khoản hoàn tác{item.originalTransactionId ? ` · Tham chiếu ${item.originalTransactionId}` : ''}</small>}</td>
            <td>{({ PENDING: 'Chờ ghi nhận', POSTED: 'Đã ghi nhận', FAILED: 'Chưa thành công', VOIDED: 'Đã hoàn tác' } as Record<string, string>)[item.status]}</td>
            <td>{bookingWhen(item.transactionTimestamp)}</td><td className={styles.numericCell}>{money(item.amount, item.currency)}</td>
          </tr>)}
        </DataTable>}
      </>}
      {statement && <>
        <RecordFacts entries={[
          ['Tổng chi phí', money(statement.totalCharges, statement.baseCurrency)],
          ['Khoản hoàn / hoàn tác', money(statement.totalRefunds, statement.baseCurrency)],
          ['Đã thanh toán', money(statement.totalPayments, statement.baseCurrency)],
          ['Còn phải thu', money(statement.outstandingBalance, statement.baseCurrency)],
          ['Số tiền cần hoàn', money(statement.refundDue, statement.baseCurrency)],
        ]} />
        <p className={styles.helper}>Lập lúc {bookingWhen(statement.startedAt)}{statement.completedAt ? ` · Hoàn thành ${bookingWhen(statement.completedAt)}` : ''}</p>
        <DataTable label="Các khoản trong quyết toán" headers={['Nội dung', 'Thời gian', 'Số tiền']}>
          {statement.items.map(item => <tr key={item.settlementItemId}><td>{item.description || 'Khoản chi được ghi nhận'}{item.itemType === 'REVERSAL' && <small> · Khoản hoàn tác{item.sourceTransactionId ? ` · ${item.sourceTransactionId}` : ''}</small>}</td><td>{bookingWhen(item.occurredAt)}</td><td className={styles.numericCell}>{money(item.amount, item.currency)}</td></tr>)}
        </DataTable>
      </>}
      {unknown && (!statement || statement.settlementId !== expectedSettlementId) && <Notice tone="warning" title={notice ? 'Chưa tải lại được bảng quyết toán' : 'Chưa xác nhận được kết quả lập quyết toán'}>Bảng quyết toán hiện có chưa đủ để xác định kết quả của thao tác vừa gửi. Không gửi lại yêu cầu; liên hệ bộ phận tài chính để đối chiếu.</Notice>}
      {error && !confirm && <Notice tone="error" title="Chưa lập được quyết toán">{error}</Notice>}
      <div className={styles.formActions}>
        {!statement && !unknown && fresh && data.account.settlementStatus === null && data.account.accountStatus !== 'CLOSED' && <Button tone="secondary" onClick={() => setConfirm(true)}>Lập quyết toán chi tiêu trên tàu</Button>}
        <Button tone="text" disabled={busy} onClick={query.retry}>Kiểm tra lại quyết toán</Button>
      </div>
    </>}
    {confirm && data && <Modal title="Lập quyết toán chi tiêu trên tàu" busy={busy} onClose={() => { if (!busy) setConfirm(false) }} footer={<><Button tone="secondary" disabled={busy} onClick={() => setConfirm(false)}>Quay lại</Button><Button busy={busy} disabled={unknown || busy || !fresh || Boolean(statement) || data.account.settlementStatus !== null || data.account.accountStatus === 'CLOSED'} onClick={() => void initiate()}>Lập bảng quyết toán</Button></>}>
      <RecordFacts entries={[['Tiền tệ', data.account.currency], ...(folio ? [['Còn phải thu', money(folio.balance.outstandingBalance, folio.balance.baseCurrency)]] as const : [])]} />
      <p>Hệ thống đối chiếu chi phí, khoản thanh toán và giao dịch chưa đồng bộ của tài khoản chi tiêu thuộc đặt chỗ này.</p>
      <p>Nếu không còn số dư phải thu và không có tranh chấp, hệ thống sẽ đóng tài khoản chi tiêu. Thao tác này không thực hiện thu hoặc hoàn tiền.</p>
      {error && <Notice tone={unknown ? 'warning' : 'error'} title={unknown ? 'Cần kiểm tra kết quả trước khi gửi lại' : 'Chưa lập được quyết toán'}>{error}</Notice>}
    </Modal>}
  </Panel>
}
