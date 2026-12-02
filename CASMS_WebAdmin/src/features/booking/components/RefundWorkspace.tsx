import { useCallback, useId, useRef, useState } from 'react'
import { ApiError, useReadQuery } from '@/shared/api'
import { useSessionAccess } from '@/shared/auth'
import { downloadCsv } from '@/shared/lib/download-csv'
import { mutationOutcomeUnknown } from '@/shared/lib/mutation-outcome'
import { validRefundAmount } from '../model/financial-decimal'
import {
  evaluateRefundRecovery,
  hashRefundText,
  readStoredRefundIntent,
  refundApi,
  refundStatusLabels as refundStatus,
  writeStoredRefundIntent,
  type RefundAction,
  type RefundRecord,
  type RefundStatus,
  type RefundTotal,
  type StoredRefundIntent,
} from '../api/refund-api'
import { Badge, Button, DataTable, Field, Loading, Modal, Notice, Panel } from '@/shared/ui'
import styles from './LiveBooking.module.css'

const refundTone: Record<RefundStatus, 'warning' | 'info' | 'success' | 'error' | 'neutral'> = {
  Requested: 'warning',
  Approved: 'info',
  Completed: 'success',
  Failed: 'error',
  Rejected: 'neutral',
}

export function RefundSummary() {
  const access = useSessionAccess()
  const id = useId()
  const [from, setFrom] = useState('')
  const [until, setUntil] = useState('')
  const [fieldErrors, setFieldErrors] = useState<{ from?: string; until?: string }>({})
  const [rows, setRows] = useState<RefundTotal[] | null>(null)
  const [range, setRange] = useState<{ from: string; until: string } | null>(null)
  const [appliedDates, setAppliedDates] = useState<{ from: string; until: string } | null>(null)
  const exportLock = useRef(false)
  const rangeStale = Boolean(range && appliedDates && (from !== appliedDates.from || until !== appliedDates.until))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function download() {
    if (!range || rangeStale || exportLock.current) return
    exportLock.current = true
    setBusy(true); setError('')
    try {
      const csv = await refundApi.exportReport(range)
      downloadCsv(csv, 'bao-cao-hoan-tien.csv')
    } catch (value) {
      setError(value instanceof Error ? value.message : 'Chưa xuất được báo cáo.')
    } finally { exportLock.current = false; setBusy(false) }
  }

  return (
    <Panel title="Tổng hợp hoàn tiền">
      <p className={styles.helper}>
        Số liệu được tổng hợp theo ngày tạo yêu cầu hoàn tiền (giờ Việt Nam) và tách riêng theo từng đơn vị tiền tệ; không phản ánh ngày chi tiền thực tế.
      </p>
      <form
        className={styles.financeReportForm}
        noValidate
        onSubmit={async e => {
          e.preventDefault()
          if (busy) return
          const nextErrors: { from?: string; until?: string } = {}
          if (!from) nextErrors.from = 'Chọn ngày bắt đầu.'
          if (!until) nextErrors.until = 'Chọn ngày kết thúc.'
          if (from && until && from > until) nextErrors.until = 'Ngày kết thúc phải từ ngày bắt đầu trở đi.'
          setFieldErrors(nextErrors)
          if (Object.keys(nextErrors).length > 0) {
            setError('')
            return
          }
          setBusy(true); setError(''); setRows(null); setRange(null); setAppliedDates(null)
          try {
            const start = new Date(from + 'T00:00:00+07:00')
            const end = new Date(new Date(until + 'T00:00:00+07:00').getTime() + 86_400_000)
            if (start >= end) { setError('Ngày kết thúc phải từ ngày bắt đầu trở đi.'); return }
            const applied = { from: start.toISOString(), until: end.toISOString() }
            setRows(await refundApi.report(applied))
            setRange(applied)
            setAppliedDates({ from, until })
          } catch (value) { setError(value instanceof Error ? value.message : 'Chưa tải được số liệu.') }
          finally { setBusy(false) }
        }}
      >
        <Field htmlFor={id + '-from'} label="Từ ngày tạo yêu cầu (giờ Việt Nam) *" error={fieldErrors.from}>
          <input id={id + '-from'} type="date" required aria-invalid={Boolean(fieldErrors.from)} value={from} onChange={e => { setFrom(e.target.value); setFieldErrors(prev => ({ ...prev, from: undefined })) }} />
        </Field>
        <Field htmlFor={id + '-until'} label="Đến hết ngày tạo yêu cầu (giờ Việt Nam) *" error={fieldErrors.until}>
          <input id={id + '-until'} type="date" required aria-invalid={Boolean(fieldErrors.until)} value={until} onChange={e => { setUntil(e.target.value); setFieldErrors(prev => ({ ...prev, until: undefined })) }} />
        </Field>
        <div className={styles.formActions}>
          <Button type="submit" autoWidth busy={busy}>Xem tổng hợp</Button>
          {range && access.has('REPORT_GENERATE') && (
            <Button tone="secondary" autoWidth busy={busy} disabled={rangeStale} onClick={() => void download()}>Xuất CSV</Button>
          )}
        </div>
      </form>
      {rangeStale && <p className={styles.helper} role="status">Khoảng ngày đã thay đổi. Bấm Xem tổng hợp để cập nhật dữ liệu trước khi xuất CSV.</p>}
      {error && <Notice title="Chưa tải được tổng hợp" tone="error">{error}</Notice>}
      {rows && (rows.length ? (
        <DataTable label="Tổng hợp hoàn tiền theo trạng thái" headers={['Tiền tệ', 'Trạng thái', 'Số yêu cầu', 'Tổng yêu cầu', 'Tổng đã duyệt (không đồng nghĩa đã chi)']}>
          {rows.map(row => (
            <tr key={row.currency + row.status}>
              <td>{row.currency}</td>
              <td><Badge label={refundStatus[row.status]} tone={refundTone[row.status]} /></td>
              <td className={styles.numericCell}>{row.count.toLocaleString('vi-VN')}</td>
              <td className={styles.numericCell}>{row.requestedAmount.toLocaleString('vi-VN')}</td>
              <td className={styles.numericCell}>{row.approvedAmount.toLocaleString('vi-VN')}</td>
            </tr>
          ))}
        </DataTable>
      ) : (
        <p className={styles.helper}>Không có yêu cầu hoàn tiền trong khoảng ngày đã chọn.</p>
      ))}
    </Panel>
  )
}

const refundActionLabels: Record<RefundAction, string> = {
  approve: 'Duyệt số tiền hoàn',
  reject: 'Từ chối hoàn tiền',
  complete: 'Ghi nhận chứng từ hoàn tiền',
}

function RefundStepper({ row }: { row: RefundRecord }) {
  const isApprovedOrDone = row.status === 'Approved' || row.status === 'Completed'
  const isCompleted = row.status === 'Completed'
  const isRejected = row.status === 'Rejected'
  const isFailed = row.status === 'Failed'

  return (
    <ol aria-label="Tiến trình xử lý hoàn tiền" style={{ listStyle: 'none', margin: '8px 0', padding: 0, display: 'grid', gap: '4px', fontSize: '13px' }}>
      <li><strong>1. Tiếp nhận yêu cầu hoàn:</strong> {row.requestedAmount.toLocaleString('vi-VN')} {row.currency}</li>
      <li>
        <strong>2. Phê duyệt số tiền hoàn:</strong>{' '}
        {row.approvedAmount != null
          ? `Đã duyệt ${row.approvedAmount.toLocaleString('vi-VN')} ${row.currency}`
          : isRejected ? 'Đã từ chối' : 'Chờ duyệt hạn mức'}
      </li>
      <li>
        <strong>3. Ghi nhận chứng từ chi tiền:</strong>{' '}
        {isCompleted && row.processorOrReceiptReference
          ? `Đã ghi nhận chứng từ ${row.processorOrReceiptReference}`
          : isFailed
            ? 'Cần đối soát kết quả chi tiền'
            : isApprovedOrDone
              ? 'Chưa xác minh khoản tiền đã được trả lại'
              : 'Chưa đến bước ghi nhận'}
      </li>
      <li>
        <strong>4. Hoàn tất:</strong>{' '}
        {isCompleted ? 'Đã cập nhật hồ sơ tài chính và chứng từ điều chỉnh (nếu áp dụng).' : 'Chưa hoàn tất.'}
      </li>
    </ol>
  )
}

function ManualRefundAction({ record, onChanged }: { record: RefundRecord; onChanged: () => void }) {
  const access = useSessionAccess()
  const id = useId()
  const recoveryKey = `refund-pending:${access.userId ?? ''}:${record.refundId}`
  const [intentState, setIntentState] = useState<{ scope: string; value: StoredRefundIntent | null }>(() => ({
    scope: recoveryKey,
    value: readStoredRefundIntent(recoveryKey),
  }))
  const pendingIntent = intentState.scope === recoveryKey ? intentState.value : readStoredRefundIntent(recoveryKey)
  const setPendingIntent = (value: StoredRefundIntent | null) => setIntentState({ scope: recoveryKey, value })

  const [action, setAction] = useState<RefundAction | ''>('')
  const [value, setValue] = useState('')
  const [confirmOpen, setConfirmOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [recoveryFeedback, setRecoveryFeedback] = useState<{ tone: 'success' | 'warning'; message: string; canClear?: boolean } | null>(null)
  const lock = useRef(false)

  const options: RefundAction[] = record.status === 'Requested'
    ? ['approve', 'reject']
    : record.status === 'Approved'
      ? ['complete', 'reject']
      : []

  // E02-11: Do NOT hide unresolved recovery when record reaches a terminal status (Completed/Rejected)!
  if (!options.length && !pendingIntent && !recoveryFeedback) return null
  const isVnd = record.currency.trim().toUpperCase() === 'VND'

  function validateBeforeConfirm(): boolean {
    const input = value.trim()
    if (!action || !options.includes(action)) return false
    if (!input) {
      setError(
        action === 'approve'
          ? 'Nhập số tiền duyệt hoàn.'
          : action === 'reject'
            ? 'Nhập lý do từ chối hoàn tiền.'
            : 'Nhập mã biên lai hoặc tham chiếu giao dịch đã thực hiện.',
      )
      return false
    }
    if (action === 'approve' && !validRefundAmount(input, record.requestedAmount, record.currency)) {
      setError(
        isVnd
          ? 'Số tiền hoàn bằng VND phải là số nguyên dương trong giới hạn yêu cầu (không chứa phần thập phân).'
          : 'Nhập số tiền dương trong giới hạn yêu cầu, tối đa 4 chữ số thập phân.',
      )
      return false
    }
    if (action === 'complete' && input.length > 255) {
      setError('Mã biên lai hoặc tham chiếu giao dịch không được vượt quá 255 ký tự.')
      return false
    }
    setError('')
    return true
  }

  async function submit() {
    const input = value.trim()
    if (lock.current || pendingIntent || !action || !options.includes(action)) return
    lock.current = true
    setBusy(true)
    setError('')
    setRecoveryFeedback(null)
    const intent: StoredRefundIntent = action === 'approve'
      ? { action, approvedAmount: input }
      : action === 'complete'
        ? { action, receiptRef: input }
        : { action, reasonHash: hashRefundText(input) }

    if (!writeStoredRefundIntent(recoveryKey, intent)) {
      setPendingIntent({ action: 'unknown', legacyActionOnly: true })
      setError('Chưa lưu được tham chiếu thao tác trên trình duyệt. Yêu cầu hoàn tiền chưa được gửi.')
      lock.current = false
      setBusy(false)
      return
    }

    try {
      if (action === 'approve') await refundApi.approve(record.refundId, input)
      else if (action === 'reject') await refundApi.reject(record.refundId, input)
      else await refundApi.complete(record.refundId, input)

      writeStoredRefundIntent(recoveryKey, null)
      setPendingIntent(null)
      setConfirmOpen(false)
      setAction('')
      setValue('')
      onChanged()
    } catch (failure) {
      if (mutationOutcomeUnknown(failure)) {
        setPendingIntent(intent)
        setConfirmOpen(false)
        setError('Chưa xác minh được kết quả thao tác trước. Kiểm tra trạng thái hồ sơ trên hệ thống trước khi tiếp tục.')
      } else {
        writeStoredRefundIntent(recoveryKey, null)
        setPendingIntent(null)
        if (failure instanceof ApiError && failure.code === 'REFUND_DUPLICATE_REFERENCE') {
          setError('Mã chứng từ này đã được ghi nhận cho một khoản hoàn khác của cùng giao dịch thanh toán. Vui lòng kiểm tra lại chứng từ trước khi tiếp tục.')
          setConfirmOpen(false)
          onChanged()
        } else {
          setError(failure instanceof Error ? failure.message : 'Chưa lưu được thao tác hoàn tiền.')
          if (failure instanceof ApiError && failure.status === 409) {
            setConfirmOpen(false)
            onChanged()
          }
        }
      }
    } finally {
      lock.current = false
      setBusy(false)
    }
  }

  async function checkResult() {
    if (lock.current || !pendingIntent) return
    lock.current = true
    setBusy(true)
    setError('')
    try {
      const fresh = await refundApi.get(record.refundId)
      const outcome = evaluateRefundRecovery(pendingIntent, fresh)
      if (outcome.kind === 'matched') {
        writeStoredRefundIntent(recoveryKey, null)
        setPendingIntent(null)
        setConfirmOpen(false)
        setRecoveryFeedback({ tone: 'success', message: outcome.message })
        onChanged()
      } else if (outcome.kind === 'not_applied') {
        setRecoveryFeedback({ tone: 'warning', message: outcome.message, canClear: true })
      } else {
        setRecoveryFeedback({ tone: 'warning', message: outcome.message, canClear: true })
        onChanged()
      }
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Chưa tải được kết quả hoàn tiền.')
    } finally {
      lock.current = false
      setBusy(false)
    }
  }

  const label = action === 'approve'
    ? `Số tiền duyệt (${record.currency}) *`
    : action === 'reject'
      ? 'Lý do từ chối *'
      : 'Mã biên lai hoặc tham chiếu giao dịch *'

  return (
    <>
      {pendingIntent && (
        <Notice title="Cần đối chiếu kết quả hoàn tiền" tone="warning">
          <p>{error || 'Thao tác trước chưa rõ kết quả. Kiểm tra trạng thái thực tế trên hệ thống trước khi tiếp tục.'}</p>
          <div className={styles.formActions}>
            <Button tone="secondary" size="compact" autoWidth busy={busy} disabled={busy} onClick={() => void checkResult()}>
              Kiểm tra kết quả vừa gửi
            </Button>
            {recoveryFeedback?.canClear && (
              <Button
                tone="secondary"
                size="compact"
                autoWidth
                disabled={busy}
                onClick={() => {
                  writeStoredRefundIntent(recoveryKey, null)
                  setPendingIntent(null)
                  setRecoveryFeedback(null)
                  setError('')
                }}
              >
                Đã đối chiếu hồ sơ thực tế
              </Button>
            )}
          </div>
        </Notice>
      )}
      {recoveryFeedback && <Notice title="Kết quả đối chiếu hoàn tiền" tone={recoveryFeedback.tone}>{recoveryFeedback.message}</Notice>}
      {!pendingIntent && options.length > 0 && (
        <>
          <form
            className={styles.stack}
            noValidate
            onSubmit={event => {
              event.preventDefault()
              if (validateBeforeConfirm()) setConfirmOpen(true)
            }}
          >
            <div className={styles.financeInlineForm}>
              <Field htmlFor={id} label="Thao tác hoàn tiền">
                <select
                  id={id}
                  value={action}
                  disabled={busy}
                  onChange={event => {
                    setAction(event.target.value as RefundAction | '')
                    setValue('')
                    setError('')
                  }}
                >
                  <option value="">Chọn thao tác</option>
                  {options.map(option => <option key={option} value={option}>{refundActionLabels[option]}</option>)}
                </select>
              </Field>
              {action && (
                <Field
                  htmlFor={id + '-value'}
                  label={label}
                  error={error || undefined}
                  hint={
                    action === 'complete'
                      ? 'Thao tác này ghi nhận khoản hoàn đã thực hiện, không tự động chuyển tiền cho khách hàng.'
                      : action === 'approve' && isVnd
                        ? 'Nhập số nguyên VND (ví dụ: 500000).'
                        : undefined
                  }
                >
                  <input
                    id={id + '-value'}
                    required
                    aria-invalid={Boolean(error)}
                    value={value}
                    maxLength={action === 'reject' ? 1000 : 255}
                    inputMode={action === 'approve' ? (isVnd ? 'numeric' : 'decimal') : undefined}
                    onChange={event => { setValue(event.target.value); if (error) setError('') }}
                  />
                </Field>
              )}
            </div>
            {action && (
              <div className={styles.formActions}>
                <Button type="submit" size="compact" autoWidth tone={action === 'reject' ? 'danger' : 'primary'} busy={busy}>
                  {refundActionLabels[action]}
                </Button>
              </div>
            )}
          </form>
          {confirmOpen && action && (
            <Modal
              title={`Xác nhận ${refundActionLabels[action].toLocaleLowerCase('vi')}`}
              busy={busy}
              onClose={() => { if (!busy) setConfirmOpen(false) }}
              footer={(
                <>
                  <Button tone="secondary" data-overlay-dismiss disabled={busy} onClick={() => setConfirmOpen(false)}>Hủy</Button>
                  <Button tone={action === 'reject' ? 'danger' : 'primary'} busy={busy} onClick={() => void submit()}>
                    {refundActionLabels[action]}
                  </Button>
                </>
              )}
            >
              <p>Số tiền yêu cầu hoàn: <strong>{record.requestedAmount.toLocaleString('vi-VN')} {record.currency}</strong></p>
              {action === 'approve' && (
                <p>
                  Số tiền phê duyệt: <strong>{Number(value.trim()).toLocaleString('vi-VN')} {record.currency}</strong>. Thao tác này phê duyệt hạn mức hoàn tiền (chưa ghi nhận đã chi tiền) và chuyển sang bước ghi nhận chứng từ chi tiền.
                </p>
              )}
              {action === 'reject' && (
                <p>Lý do từ chối: <strong>{value.trim()}</strong>. Thao tác này sẽ đóng yêu cầu hoàn tiền mà không mở lại đặt chỗ đã hủy.</p>
              )}
              {action === 'complete' && (
                <p>
                  Mã chứng từ chi tiền: <strong>{value.trim()}</strong>. Thao tác này ghi nhận khoản hoàn đã thực hiện, không tự động chuyển tiền cho khách hàng.
                </p>
              )}
              {error && <Notice title="Chưa thể thực hiện" tone="error">{error}</Notice>}
            </Modal>
          )}
        </>
      )}
    </>
  )
}

export function RefundHistory({
  bookingId,
  bookingStatus,
  cancellationReason,
  grossCollectedAmount,
  onChanged,
}: {
  bookingId: string
  bookingStatus?: string | null
  cancellationReason?: string | null
  grossCollectedAmount?: number | null
  onChanged?: () => void
}) {
  const access = useSessionAccess()
  // E02-12: Separate read eligibility (PAYMENT_READ or PAYMENT_REFUND) from write eligibility (PAYMENT_REFUND).
  const canRead = access.status === 'ready'
    && access.roles.includes('FINANCE_OFFICER')
    && (access.has('PAYMENT_READ') || access.has('PAYMENT_REFUND'))
  const canMutate = access.status === 'ready'
    && access.roles.includes('FINANCE_OFFICER')
    && access.has('PAYMENT_REFUND')

  const query = useReadQuery(
    `finance-refunds:${access.userId}:${bookingId}:${canRead}`,
    useCallback(signal => (canRead ? refundApi.forBooking(bookingId, signal) : Promise.resolve(null)), [canRead, bookingId]),
  )

  if (!canRead) return null

  return (
    <Panel title="Hồ sơ hoàn tiền">
      {query.loading && <Loading label="Đang tải hồ sơ hoàn tiền…" />}
      {query.error && (
        <Notice title="Chưa tải được hồ sơ hoàn tiền" tone="error">
          <Button tone="secondary" size="compact" autoWidth onClick={query.retry}>Tải lại</Button>
        </Notice>
      )}
      {query.data && (query.data.length ? (
        <ul className={styles.financeCaseList}>
          {query.data.map(row => {
            const completedAmount = row.status === 'Completed' ? (row.approvedAmount ?? 0) : 0
            return (
              <li key={row.refundId} className={styles.financeCaseCard}>
                <div className={styles.financeCaseHead}>
                  <Badge label={refundStatus[row.status]} tone={refundTone[row.status]} />
                  <span className={styles.financeCaseAmount}>
                    Yêu cầu: {row.requestedAmount.toLocaleString('vi-VN')} {row.currency}
                  </span>
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: '8px', paddingBlock: '8px' }}>
                  <div>
                    <small>Số tiền yêu cầu hoàn</small>
                    <div><strong>{row.requestedAmount.toLocaleString('vi-VN')} {row.currency}</strong></div>
                  </div>
                  <div>
                    <small>Số tiền đã duyệt hoàn</small>
                    <div><strong>{row.approvedAmount != null ? `${row.approvedAmount.toLocaleString('vi-VN')} ${row.currency}` : 'Chưa duyệt'}</strong></div>
                  </div>
                  <div>
                    <small>Đã hoàn thực tế</small>
                    <div><strong>{completedAmount.toLocaleString('vi-VN')} {row.currency}</strong></div>
                  </div>
                </div>
                <RefundStepper row={row} />
                <div className={styles.financeCaseMeta}>
                  <p>{row.refundReason}</p>
                  <p>
                    Mã hồ sơ hoàn: <span className={styles.monoCode}>{row.refundId}</span> · Giao dịch gốc:{' '}
                    <span className={styles.monoCode}>{row.originalPaymentId}</span>
                  </p>
                  {row.rejectionReason && <p>Lý do từ chối: {row.rejectionReason}</p>}
                  {row.processorOrReceiptReference && (
                    <p>Chứng từ ghi nhận: <span className={styles.monoCode}>{row.processorOrReceiptReference}</span></p>
                  )}
                  {row.adjustmentInvoiceId && (
                    <p>Chứng từ điều chỉnh: <span className={styles.monoCode}>{row.adjustmentInvoiceId.slice(0, 8)}</span> (đối chiếu tại danh sách hóa đơn của đặt chỗ).</p>
                  )}
                </div>
                {canMutate && (
                  <ManualRefundAction
                    key={row.refundId}
                    record={row}
                    onChanged={() => { query.retry(); onChanged?.() }}
                  />
                )}
              </li>
            )
          })}
        </ul>
      ) : bookingStatus === 'Cancelled' && cancellationReason === 'HOLD_EXPIRED' && (grossCollectedAmount ?? 0) > 0 ? (
        <Notice title="Cần đối soát hoàn tiền quá hạn giữ chỗ" tone="warning">
          Đặt chỗ đã hết hạn và có khoản thanh toán được ghi nhận. Hồ sơ hoàn tiền chưa được xác nhận, cần đối soát.
        </Notice>
      ) : (
        <p className={styles.helper}>Chưa có hồ sơ hoàn tiền cho đặt chỗ này.</p>
      ))}
    </Panel>
  )
}
