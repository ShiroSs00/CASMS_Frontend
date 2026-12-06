import { useCallback, useEffect, useRef, useState } from 'react'
import { ApiError, useReadQuery } from '@/shared/api'
import { useSessionAccess } from '@/shared/auth'
import { mutationOutcomeUnknown } from '@/shared/lib/mutation-outcome'
import { Badge, Button, DataTable, Empty, Field, ListFooter, Modal, Notice, Panel } from '@/shared/ui'
import {
  cancellationApi,
  classifyCancellationReadback,
  hashCancellationReason,
  readCancellationIntent,
  readDecisionIntent,
  verifyCancellationDecisionReadback,
  writeCancellationIntent,
  writeDecisionIntent,
  type CancellationAction,
  type CancellationCase,
  type CancellationScenario,
  type CancellationStatus,
  type StoredCancellationIntent,
  type StoredDecisionIntent,
} from './api'
import styles from './CancellationCases.module.css'

const statusLabels: Record<CancellationStatus, string> = {
  PENDING_OPS: 'Chờ xác minh vận hành',
  PENDING_FINANCE: 'Chờ tài chính duyệt',
  COMPLETED: 'Đã duyệt hủy đặt chỗ',
  REJECTED: 'Từ chối yêu cầu hủy',
  WITHDRAWN: 'Đã rút yêu cầu hủy',
}

const statusTones: Record<CancellationStatus, 'warning' | 'success' | 'error' | 'neutral'> = {
  PENDING_OPS: 'warning',
  PENDING_FINANCE: 'warning',
  COMPLETED: 'success',
  REJECTED: 'error',
  WITHDRAWN: 'neutral',
}

const scenarioLabels: Record<CancellationScenario, string> = {
  CUSTOMER: 'Khách yêu cầu hủy',
  COMPANY: 'Hãng chủ động hủy',
  OPERATIONAL_DISRUPTION: 'Sự cố vận hành',
}

const actionLabels: Record<CancellationAction, string> = {
  verify: 'Xác minh sự cố vận hành',
  approve: 'Duyệt hủy đặt chỗ',
  reject: 'Từ chối yêu cầu hủy',
  withdraw: 'Rút yêu cầu hủy',
}

function formatTime(value?: string | null) {
  if (!value) return 'Chưa có'
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? value : new Intl.DateTimeFormat('vi-VN', { dateStyle: 'short', timeStyle: 'short', hourCycle: 'h23' }).format(date)
}

function CaseActions({ item, onChanged }: { item: CancellationCase; onChanged: () => void }) {
  const access = useSessionAccess()
  const decisionStorageKey = `ocevie.admin.cancel.decision.v1:${access.userId ?? ''}:${item.bookingId}:${item.caseId}`
  const [action, setAction] = useState<CancellationAction | null>(null)
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [feedback, setFeedback] = useState<{ tone: 'success' | 'warning' | 'info'; message: string } | null>(null)
  const [decisionState, setDecisionState] = useState<{ scope: string; value: StoredDecisionIntent | null }>(() => ({
    scope: decisionStorageKey,
    value: access.userId ? readDecisionIntent(decisionStorageKey, item.caseId, item.bookingId, access.userId) : null,
  }))
  const unknownDecision = decisionState.scope === decisionStorageKey
    ? decisionState.value
    : (access.userId ? readDecisionIntent(decisionStorageKey, item.caseId, item.bookingId, access.userId) : null)
  const setUnknownDecision = (value: StoredDecisionIntent | null) => setDecisionState({ scope: decisionStorageKey, value })
  const lock = useRef(false)

  if (!item.allowedActions.length && !unknownDecision && !feedback) return null

  const needsReason = action === 'approve' || action === 'reject'

  async function submit() {
    if (!action || lock.current || unknownDecision || !access.userId) return
    if (needsReason && !reason.trim()) {
      setError('Nhập lý do quyết định.')
      return
    }
    lock.current = true
    setBusy(true)
    setError('')
    setFeedback(null)
    const attemptedAction = action
    const attemptedRevision = item.revision
    const decisionIntent: StoredDecisionIntent = {
      caseId: item.caseId,
      bookingId: item.bookingId,
      actorId: access.userId,
      action: attemptedAction,
      revision: attemptedRevision,
      previousStatus: item.status,
      reasonHash: reason.trim() ? hashCancellationReason(reason) : undefined,
      state: 'pending',
    }
    writeDecisionIntent(decisionStorageKey, decisionIntent)
    try {
      const updated = await cancellationApi.transition(item.caseId, attemptedAction, attemptedRevision, reason, item.bookingId)
      writeDecisionIntent(decisionStorageKey, null)
      setAction(null)
      setReason('')
      setUnknownDecision(null)
      if (attemptedAction === 'approve' && updated.status === 'COMPLETED') {
        setFeedback({ tone: 'success', message: 'Đã duyệt hủy đặt chỗ và cập nhật trạng thái đặt chỗ.' })
      } else if (attemptedAction === 'reject' && updated.status === 'REJECTED') {
        setFeedback({ tone: 'info', message: 'Đã từ chối yêu cầu hủy. Đặt chỗ vẫn giữ nguyên trạng thái.' })
      } else if (attemptedAction === 'verify' && updated.status === 'PENDING_FINANCE') {
        setFeedback({ tone: 'success', message: 'Đã xác minh sự cố vận hành và chuyển sang bộ phận tài chính duyệt.' })
      } else {
        setFeedback({ tone: 'info', message: `Đã cập nhật yêu cầu sang trạng thái: ${statusLabels[updated.status]}.` })
      }
      onChanged()
    } catch (value) {
      if (mutationOutcomeUnknown(value)) {
        const persistedUnknown: StoredDecisionIntent = { ...decisionIntent, state: 'unknown' }
        writeDecisionIntent(decisionStorageKey, persistedUnknown)
        setUnknownDecision(persistedUnknown)
        setAction(null)
        setError('Chưa xác minh được kết quả thao tác trước. Vui lòng kiểm tra lại hồ sơ trước khi tiếp tục.')
      } else if (value instanceof ApiError && (value.status === 409 || value.code === 'CANCELLATION_STALE_REVISION')) {
        writeDecisionIntent(decisionStorageKey, null)
        setAction(null)
        setError(value.code === 'CANCELLATION_STALE_REVISION'
          ? 'Yêu cầu đã thay đổi phiên bản. Vui lòng xem lại trạng thái mới nhất trước khi quyết định.'
          : value.message)
        onChanged()
      } else {
        writeDecisionIntent(decisionStorageKey, null)
        setError(value instanceof Error ? value.message : 'Chưa cập nhật được yêu cầu hủy.')
      }
    } finally {
      lock.current = false
      setBusy(false)
    }
  }

  async function verifyUnknownDecision() {
    if (!unknownDecision || lock.current) return
    lock.current = true
    setBusy(true)
    setError('')
    try {
      const latest = await cancellationApi.detail(unknownDecision.caseId)
      const outcome = verifyCancellationDecisionReadback(unknownDecision, latest, access.userId)
      writeDecisionIntent(decisionStorageKey, null)
      setUnknownDecision(null)

      if (outcome === 'unchanged') {
        setFeedback({
          tone: 'warning',
          message: 'Hệ thống chưa ghi nhận thay đổi cho yêu cầu này. Bạn có thể kiểm tra lại và thao tác nếu vẫn cần.',
        })
      } else if (outcome === 'confirmed-self') {
        setFeedback({
          tone: 'success',
          message: latest.status === 'COMPLETED'
            ? 'Đã xác minh trên hệ thống: Đã duyệt hủy đặt chỗ và cập nhật trạng thái đặt chỗ.'
            : `Đã xác minh trên hệ thống: ${statusLabels[latest.status]}.`,
        })
      } else {
        setFeedback({
          tone: 'warning',
          message: `Yêu cầu đã được cập nhật bởi tài khoản khác hoặc sang trạng thái khác (${statusLabels[latest.status]}). Không tự gửi lại thao tác cũ.`,
        })
      }
      onChanged()
    } catch (value) {
      setError(value instanceof Error ? value.message : 'Chưa tải được trạng thái yêu cầu hủy. Vui lòng thử lại.')
    } finally {
      lock.current = false
      setBusy(false)
    }
  }

  return (
    <>
      <div className={styles.actions}>
        {item.allowedActions.map(next => (
          <Button
            key={next}
            size="compact"
            autoWidth
            disabled={busy || Boolean(unknownDecision)}
            tone={next === 'approve' ? 'danger' : next === 'verify' ? 'primary' : 'secondary'}
            onClick={() => { setAction(next); setReason(''); setError(''); setFeedback(null) }}
          >
            {actionLabels[next]}
          </Button>
        ))}
      </div>
      {unknownDecision && (
        <Notice title="Chưa xác minh được kết quả quyết định" tone="warning">
          <p>Chưa xác minh được kết quả thao tác trước. Vui lòng kiểm tra lại hồ sơ trước khi tiếp tục.</p>
          <Button tone="secondary" size="compact" autoWidth busy={busy} disabled={busy} onClick={() => void verifyUnknownDecision()}>
            Kiểm tra lại trạng thái yêu cầu
          </Button>
        </Notice>
      )}
      {feedback && <Notice title="Kết quả kiểm tra yêu cầu hủy" tone={feedback.tone}>{feedback.message}</Notice>}
      {error && !action && <Notice title="Chưa thể thực hiện" tone="error">{error}</Notice>}
      {action && (
        <Modal
          title={actionLabels[action]}
          busy={busy}
          onClose={() => { if (!busy) setAction(null) }}
          footer={(
            <>
              <Button tone="secondary" disabled={busy} onClick={() => setAction(null)}>Quay lại</Button>
              <Button tone={action === 'approve' ? 'danger' : 'primary'} busy={busy} disabled={busy} onClick={() => void submit()}>
                {actionLabels[action]}
              </Button>
            </>
          )}
        >
          <p>
            <strong>Kịch bản:</strong> {scenarioLabels[item.scenario]} · <strong>Trạng thái hiện tại:</strong> {statusLabels[item.status]} · <strong>Phiên bản:</strong> #{item.revision}
          </p>
          <p>
            {action === 'approve'
              ? 'Duyệt hủy sẽ chuyển đặt chỗ sang Đã hủy, đóng hiệu lực gán cabin và tạo yêu cầu hoàn tiền (nếu có khoản thu đủ điều kiện) để bộ phận tài chính xử lý riêng.'
              : action === 'reject'
                ? 'Từ chối yêu cầu sẽ giữ nguyên trạng thái đặt chỗ và cabin hiện hành.'
                : action === 'verify'
                  ? 'Xác minh sự cố vận hành sẽ chuyển yêu cầu hủy sang hàng chờ bộ phận tài chính xem xét.'
                  : 'Rút yêu cầu hủy sẽ đóng yêu cầu này và giữ nguyên đặt chỗ.'}
          </p>
          {needsReason && (
            <Field htmlFor={`cancel-decision-${item.caseId}`} label="Lý do quyết định *">
              <textarea
                id={`cancel-decision-${item.caseId}`}
                value={reason}
                disabled={busy}
                onChange={event => { setReason(event.target.value); setError('') }}
              />
            </Field>
          )}
          {error && <Notice title="Chưa thực hiện được" tone="error">{error}</Notice>}
        </Modal>
      )}
    </>
  )
}

export function CancellationQueue({
  issueId,
  operations = false,
  onInspectBooking,
}: {
  issueId?: string
  operations?: boolean
  onInspectBooking?: (bookingId: string) => void
}) {
  const access = useSessionAccess()
  const allowed = access.status === 'ready' && (
    issueId || operations
      ? access.roles.includes('OPERATIONS_MANAGER')
      : access.roles.includes('FINANCE_OFFICER') && access.has('PAYMENT_REFUND')
  )
  const [page, setPage] = useState(0)
  const query = useReadQuery(
    `cancellation-queue:${access.userId}:${issueId ?? ''}:${operations}:${page}:${allowed}`,
    useCallback(signal => (allowed ? cancellationApi.queue(page, issueId, signal) : Promise.resolve(null)), [allowed, issueId, page]),
  )
  if (!allowed) return null
  if (query.error instanceof ApiError && (query.error.status === 403 || query.error.status === 404)) return null

  const rows = query.data?.content ?? []
  return (
    <Panel title={issueId || operations ? 'Yêu cầu hủy liên quan sự cố' : 'Yêu cầu hủy chờ duyệt tài chính'}>
      {query.loading && <p role="status">Đang tải hàng chờ yêu cầu hủy…</p>}
      {query.error && (
        <Notice title="Chưa tải được danh sách yêu cầu hủy" tone="error">
          <Button tone="secondary" size="compact" autoWidth onClick={query.retry}>Tải lại</Button>
        </Notice>
      )}
      {query.data && !query.loading && !query.error && (rows.length ? (
        <>
          <DataTable
            label="Yêu cầu hủy chờ xử lý"
            headers={['Đặt chỗ', 'Kịch bản', 'Trạng thái', 'Lý do', 'Thời điểm gửi', 'Thao tác']}
          >
            {rows.map(item => (
              <tr key={item.caseId}>
                <td>
                  <code>{item.bookingId.slice(0, 8)}</code>
                  {onInspectBooking && (
                    <div>
                      <Button tone="text" size="compact" autoWidth onClick={() => onInspectBooking(item.bookingId)}>
                        Mở đặt chỗ
                      </Button>
                    </div>
                  )}
                </td>
                <td>{scenarioLabels[item.scenario]}</td>
                <td><Badge label={statusLabels[item.status]} tone={statusTones[item.status]} /></td>
                <td>{item.reason}</td>
                <td>{formatTime(item.requestedAt)}</td>
                <td><CaseActions item={item} onChanged={query.retry} /></td>
              </tr>
            ))}
          </DataTable>
          {query.data.totalPages > 1 && (
            <ListFooter summary={`${query.data.totalElements} yêu cầu`}>
              <Button tone="secondary" size="compact" disabled={page === 0} onClick={() => setPage(v => v - 1)}>Trang trước</Button>
              <span>Trang {page + 1} / {query.data.totalPages}</span>
              <Button tone="secondary" size="compact" disabled={page + 1 >= query.data.totalPages} onClick={() => setPage(v => v + 1)}>Trang sau</Button>
            </ListFooter>
          )}
        </>
      ) : (
        <Empty title="Không có yêu cầu hủy nào đang chờ xử lý">
          <p>Các yêu cầu hủy cần xử lý trong phạm vi quyền của bạn sẽ hiển thị tại đây.</p>
        </Empty>
      ))}
    </Panel>
  )
}

export function StaffCancellation({
  bookingId,
  bookingStatus,
  formatDate,
  onChanged,
  onLegacyAvailable,
  confirmRequest = false,
}: {
  bookingId: string
  bookingStatus: string
  formatDate: (value?: string | null) => string
  onChanged: () => void
  onLegacyAvailable?: (bookingId: string) => void
  confirmRequest?: boolean
}) {
  const access = useSessionAccess()
  const canRead = access.status === 'ready' && (
    (access.roles.includes('BOOKING_AGENT') && access.has('BOOKING_READ'))
    || (access.roles.includes('FINANCE_OFFICER') && access.has('PAYMENT_REFUND'))
  )
  const canCreate = access.status === 'ready' && access.roles.includes('BOOKING_AGENT') && access.has('BOOKING_CANCEL')
  const query = useReadQuery(
    `staff-cancellations:${access.userId}:${bookingId}:${canRead}`,
    useCallback(signal => (canRead ? cancellationApi.history(bookingId, signal) : Promise.resolve(null)), [bookingId, canRead]),
  )

  const pendingStorageKey = `ocevie.booking-agent.cancel.v1:${access.userId ?? ''}:${bookingId}`
  const [scenario, setScenario] = useState<CancellationScenario>('CUSTOMER')
  const [reason, setReason] = useState('')
  const [issueId, setIssueId] = useState('')
  const [confirmOpen, setConfirmOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const [intentState, setIntentState] = useState<{ scope: string; value: StoredCancellationIntent | null }>(() => ({
    scope: pendingStorageKey,
    value: readCancellationIntent(pendingStorageKey, bookingId, sessionStorage, access.userId ?? undefined),
  }))
  const storedIntent = intentState.scope === pendingStorageKey
    ? intentState.value
    : readCancellationIntent(pendingStorageKey, bookingId, sessionStorage, access.userId ?? undefined)
  const setStoredIntent = (value: StoredCancellationIntent | null) => setIntentState({ scope: pendingStorageKey, value })
  const lock = useRef(false)

  // E01-10: Do NOT treat missing-booking 404 (RESOURCE_NOT_FOUND) or unauthorized errors as legacy mode.
  const legacyAvailable = Boolean(bookingStatus)
    && query.error instanceof ApiError
    && query.error.status === 404
    && query.error.code !== 'RESOURCE_NOT_FOUND'
    && query.error.code !== 'BOOKING_NOT_FOUND'

  useEffect(() => {
    onLegacyAvailable?.(legacyAvailable ? bookingId : '')
  }, [bookingId, legacyAvailable, onLegacyAvailable])

  if (!canRead || legacyAvailable) return null
  if (query.error instanceof ApiError && query.error.status === 403) return null

  const items = query.data ?? []
  const active = items.find(item => item.status === 'PENDING_OPS' || item.status === 'PENDING_FINANCE')
  const hasUnknownRequest = Boolean(storedIntent)
  const canRequest = canCreate && Boolean(query.data) && !query.loading && !query.error && !query.stale
    && !active && bookingStatus !== 'Cancelled' && !hasUnknownRequest

  function validateForm(): boolean {
    if (!reason.trim()) {
      setError('Nhập lý do yêu cầu hủy.')
      return false
    }
    if (scenario === 'OPERATIONAL_DISRUPTION' && !issueId.trim()) {
      setError('Nhập mã sự cố vận hành đã gắn với chuyến đi.')
      return false
    }
    return true
  }

  async function submit() {
    if (lock.current || !canRequest || hasUnknownRequest) return
    if (!validateForm()) return
    lock.current = true
    setBusy(true)
    setError('')
    setMessage('')
    const normalizedReason = reason.trim()
    const normalizedIssue = scenario === 'OPERATIONAL_DISRUPTION' ? issueId.trim() : undefined
    const reasonHash = hashCancellationReason(normalizedReason)
    const intent: StoredCancellationIntent = {
      key: crypto.randomUUID(),
      actorId: access.userId ?? undefined,
      bookingId,
      scenario,
      reason: normalizedReason,
      issueId: normalizedIssue,
      reasonHash,
      state: 'pending',
      createdAt: Date.now(),
    }
    if (!writeCancellationIntent(pendingStorageKey, intent)) {
      setError('Không lưu được mã chống trùng trên trình duyệt; yêu cầu hủy chưa được gửi.')
      lock.current = false
      setBusy(false)
      return
    }
    setStoredIntent(intent)
    try {
      const saved = await cancellationApi.request(
        bookingId,
        { scenario, reason: normalizedReason, issueId: normalizedIssue },
        intent.key,
      )
      writeCancellationIntent(pendingStorageKey, null)
      setStoredIntent(null)
      setReason('')
      setIssueId('')
      setConfirmOpen(false)
      setMessage(
        saved.status === 'PENDING_OPS'
          ? 'Đã gửi yêu cầu hủy do sự cố vận hành để bộ phận vận hành xác minh. Đặt chỗ chưa bị hủy.'
          : saved.status === 'PENDING_FINANCE'
            ? 'Yêu cầu hủy đang được xem xét. Đặt chỗ chưa được hủy theo yêu cầu này.'
            : `Hệ thống trả về yêu cầu ở trạng thái: ${statusLabels[saved.status]}.`,
      )
      query.retry()
      onChanged()
    } catch (value) {
      if (mutationOutcomeUnknown(value)) {
        const unknownIntent: StoredCancellationIntent = { ...intent, state: 'unknown' }
        setStoredIntent(unknownIntent)
        writeCancellationIntent(pendingStorageKey, unknownIntent)
        setConfirmOpen(false)
        setError('Chưa xác minh được kết quả thao tác trước. Vui lòng kiểm tra lại hồ sơ trước khi tiếp tục.')
      } else {
        writeCancellationIntent(pendingStorageKey, null)
        setStoredIntent(null)
        setError(value instanceof Error ? value.message : 'Chưa tạo được yêu cầu hủy.')
        if (value instanceof ApiError && value.status === 409) {
          setConfirmOpen(false)
          query.retry()
        }
      }
    } finally {
      lock.current = false
      setBusy(false)
    }
  }

  async function replayOriginalRequest() {
    if (lock.current || !storedIntent || storedIntent.legacyKeyOnly || !storedIntent.key || !storedIntent.scenario || !storedIntent.reason) return
    lock.current = true
    setBusy(true)
    setError('')
    setMessage('')
    try {
      const saved = await cancellationApi.request(
        bookingId,
        { scenario: storedIntent.scenario, reason: storedIntent.reason, issueId: storedIntent.issueId },
        storedIntent.key,
      )
      writeCancellationIntent(pendingStorageKey, null)
      setStoredIntent(null)
      setMessage(`Đã đối chiếu chính thức theo mã giao dịch gốc: ${statusLabels[saved.status]}.`)
      query.retry()
      onChanged()
    } catch (value) {
      if (mutationOutcomeUnknown(value)) {
        setError('Vẫn chưa xác minh được kết quả giao dịch gốc. Không tạo mã yêu cầu mới.')
      } else {
        writeCancellationIntent(pendingStorageKey, null)
        setStoredIntent(null)
        setError(value instanceof Error ? value.message : 'Yêu cầu gốc đã bị máy chủ từ chối.')
        query.retry()
      }
    } finally {
      lock.current = false
      setBusy(false)
    }
  }

  async function verifyUnknownRequest() {
    if (lock.current || !storedIntent) return
    lock.current = true
    setBusy(true)
    setError('')
    try {
      const fresh = await cancellationApi.history(bookingId)
      query.retry()
      const outcome = classifyCancellationReadback(storedIntent, fresh, bookingId)
      if (outcome.kind === 'active-candidate') {
        setMessage(`Lịch sử có yêu cầu khớp nội dung (${statusLabels[outcome.item.status]}). Bấm "Đối chiếu bằng mã giao dịch gốc" để xác nhận chính thức từ máy chủ.`)
      } else if (outcome.kind === 'active-other') {
        setMessage(`Đặt chỗ đang có một yêu cầu hủy khác (${statusLabels[outcome.item.status]}). Yêu cầu trước chưa được xác nhận khớp; không tự mở khóa biểu mẫu.`)
      } else if (outcome.kind === 'terminal-candidate') {
        setMessage(`Lịch sử có yêu cầu đã kết thúc khớp nội dung (${statusLabels[outcome.item.status]}). Bấm "Đối chiếu bằng mã giao dịch gốc" để xác nhận chính thức từ máy chủ.`)
      } else {
        setMessage('Chưa thấy yêu cầu hủy khớp trong lịch sử (không chứng minh giao dịch trước chưa xảy ra). Hãy đối chiếu bằng mã giao dịch gốc thay vì tạo mã mới.')
      }
    } catch (value) {
      setError(value instanceof Error ? value.message : 'Chưa kiểm tra được lịch sử yêu cầu hủy.')
    } finally {
      lock.current = false
      setBusy(false)
    }
  }

  return (
    <Panel title="Yêu cầu hủy đặt chỗ">
      {query.loading && <p role="status">Đang tải lịch sử yêu cầu hủy…</p>}
      {query.error && (
        <Notice title="Chưa tải được lịch sử yêu cầu hủy" tone="error">
          <Button tone="secondary" size="compact" autoWidth onClick={query.retry}>Tải lại</Button>
        </Notice>
      )}
      {hasUnknownRequest && (
        <Notice title="Chưa xác minh được kết quả gửi yêu cầu" tone="warning">
          <p>
            Chưa xác minh được kết quả thao tác trước. Chọn &quot;Kiểm tra lại lịch sử hủy&quot; để chỉ đọc trạng thái, hoặc chọn &quot;Tiếp tục yêu cầu gốc (cùng mã giao dịch)&quot; để gửi lại đúng yêu cầu ban đầu (nếu máy chủ chưa ghi nhận trước đó, yêu cầu gốc sẽ được tạo mới; không tạo mã trùng).
          </p>
          <div className={styles.actions}>
            <Button tone="secondary" size="compact" autoWidth busy={busy} disabled={busy} onClick={() => void verifyUnknownRequest()}>
              Kiểm tra lại lịch sử hủy
            </Button>
            {storedIntent && !storedIntent.legacyKeyOnly && storedIntent.key && storedIntent.scenario && storedIntent.reason && (
              <Button tone="primary" size="compact" autoWidth busy={busy} disabled={busy} onClick={() => void replayOriginalRequest()}>
                Tiếp tục yêu cầu gốc (cùng mã giao dịch)
              </Button>
            )}
          </div>
        </Notice>
      )}
      {message && <Notice title="Đã cập nhật yêu cầu hủy" tone="success">{message}</Notice>}
      {error && !confirmOpen && <Notice title="Chưa thực hiện được" tone="error">{error}</Notice>}

      {items.length > 0 && (
        <div className={styles.list}>
          {items.map(item => (
            <article key={item.caseId} className={styles.card}>
              <div className={styles.header}>
                <strong>{scenarioLabels[item.scenario]}</strong>
                <Badge label={statusLabels[item.status]} tone={statusTones[item.status]} />
              </div>
              <p>{item.reason}</p>
              <p className={styles.meta}>
                Gửi lúc {formatDate(item.requestedAt)}
                {item.verifiedAt ? ` · Vận hành xác minh lúc ${formatDate(item.verifiedAt)}` : ''}
                {item.decidedAt ? ` · Quyết định lúc ${formatDate(item.decidedAt)}` : ''}
              </p>
              {item.decisionReason && <p className={styles.meta}>Ghi chú quyết định: {item.decisionReason}</p>}
              <CaseActions item={item} onChanged={() => { query.retry(); onChanged() }} />
            </article>
          ))}
        </div>
      )}

      {canRequest && (
        <div className={styles.form}>
          <Field htmlFor={`staff-cancel-scenario-${bookingId}`} label="Kịch bản hủy">
            <select
              id={`staff-cancel-scenario-${bookingId}`}
              value={scenario}
              disabled={busy || hasUnknownRequest}
              onChange={event => { setScenario(event.target.value as CancellationScenario); setError('') }}
            >
              <option value="CUSTOMER">Khách yêu cầu hủy</option>
              <option value="COMPANY">Hãng chủ động hủy</option>
              <option value="OPERATIONAL_DISRUPTION">Sự cố vận hành</option>
            </select>
          </Field>
          {scenario === 'OPERATIONAL_DISRUPTION' && (
            <Field htmlFor={`staff-cancel-issue-${bookingId}`} label="Mã sự cố vận hành (UUID) *">
              <input
                id={`staff-cancel-issue-${bookingId}`}
                value={issueId}
                disabled={busy || hasUnknownRequest}
                onChange={event => { setIssueId(event.target.value); setError('') }}
              />
            </Field>
          )}
          <Field htmlFor={`staff-cancel-reason-${bookingId}`} label="Lý do hủy *">
            <textarea
              id={`staff-cancel-reason-${bookingId}`}
              value={reason}
              disabled={busy || hasUnknownRequest}
              onChange={event => { setReason(event.target.value); setError('') }}
            />
          </Field>
          <Button
            tone="secondary"
            busy={busy}
            disabled={busy || hasUnknownRequest || !reason.trim()}
            onClick={() => {
              if (!validateForm()) return
              setError('')
              if (confirmRequest) setConfirmOpen(true)
              else void submit()
            }}
          >
            Tạo yêu cầu hủy đặt chỗ
          </Button>
        </div>
      )}

      {confirmOpen && (
        <Modal
          title="Xác nhận tạo yêu cầu hủy"
          busy={busy}
          onClose={() => { if (!busy) setConfirmOpen(false) }}
          footer={(
            <>
              <Button tone="secondary" disabled={busy} onClick={() => setConfirmOpen(false)}>Quay lại</Button>
              <Button busy={busy} disabled={busy} onClick={() => void submit()}>Gửi yêu cầu hủy</Button>
            </>
          )}
        >
          <p><strong>Kịch bản:</strong> {scenarioLabels[scenario]}</p>
          {scenario === 'OPERATIONAL_DISRUPTION' && <p><strong>Mã sự cố:</strong> {issueId.trim()}</p>}
          <p><strong>Lý do:</strong> {reason.trim()}</p>
          <p>Yêu cầu hủy chưa làm thay đổi ngay trạng thái đặt chỗ; cần qua các bước xác minh và duyệt theo quy trình.</p>
          {error && <Notice title="Chưa tạo được yêu cầu" tone="error">{error}</Notice>}
        </Modal>
      )}
    </Panel>
  )
}
