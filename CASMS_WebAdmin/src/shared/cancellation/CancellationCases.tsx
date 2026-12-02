import { useCallback, useEffect, useRef, useState } from 'react'
import { ApiError, useReadQuery } from '@/shared/api'
import { useSessionAccess } from '@/shared/auth'
import { mutationOutcomeUnknown } from '@/shared/lib/mutation-outcome'
import { Badge, Button, DataTable, Empty, Field, ListFooter, Modal, Notice, Panel } from '@/shared/ui'
import {
  cancellationApi,
  type CancellationAction,
  type CancellationCase,
  type CancellationScenario,
  type CancellationStatus,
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

type StoredStaffIntent = {
  key: string
  scenario?: CancellationScenario
  issueId?: string
  reasonHash?: string
  legacyKeyOnly?: boolean
  state: 'pending' | 'unknown'
}

function hashNormalizedReason(value: string): string {
  const normalized = value.trim()
  let hash = 2166136261
  for (let i = 0; i < normalized.length; i += 1) {
    hash ^= normalized.charCodeAt(i)
    hash = Math.imul(hash, 16777619)
  }
  return (hash >>> 0).toString(16).padStart(8, '0')
}

function readStaffIntent(storageKey: string): StoredStaffIntent | null {
  try {
    const raw = sessionStorage.getItem(storageKey)
    if (!raw) return null
    if (raw.startsWith('{')) {
      const parsed = JSON.parse(raw) as Partial<StoredStaffIntent>
      if (typeof parsed.key === 'string' && parsed.key.trim()) {
        return {
          key: parsed.key,
          scenario: parsed.scenario,
          issueId: parsed.issueId,
          reasonHash: parsed.reasonHash,
          state: parsed.state === 'pending' ? 'pending' : 'unknown',
        }
      }
      return null
    }
    return { key: raw, legacyKeyOnly: true, state: 'unknown' }
  } catch {
    return null
  }
}

function writeStaffIntent(storageKey: string, intent: StoredStaffIntent | null) {
  try {
    if (intent) sessionStorage.setItem(storageKey, JSON.stringify(intent))
    else sessionStorage.removeItem(storageKey)
  } catch {
    // sessionStorage unavailable
  }
}

function formatTime(value?: string | null) {
  if (!value) return 'Chưa có'
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? value : new Intl.DateTimeFormat('vi-VN', { dateStyle: 'short', timeStyle: 'short', hourCycle: 'h23' }).format(date)
}

function CaseActions({ item, onChanged }: { item: CancellationCase; onChanged: () => void }) {
  const access = useSessionAccess()
  const [action, setAction] = useState<CancellationAction | null>(null)
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [feedback, setFeedback] = useState<{ tone: 'success' | 'warning' | 'info'; message: string } | null>(null)
  const [unknownDecision, setUnknownDecision] = useState<{
    caseId: string
    action: CancellationAction
    revision: number
  } | null>(null)
  const lock = useRef(false)

  if (!item.allowedActions.length && !unknownDecision && !feedback) return null

  const needsReason = action === 'approve' || action === 'reject'

  async function submit() {
    if (!action || lock.current || unknownDecision) return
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
    try {
      const updated = await cancellationApi.transition(item.caseId, attemptedAction, attemptedRevision, reason, item.bookingId)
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
        setUnknownDecision({ caseId: item.caseId, action: attemptedAction, revision: attemptedRevision })
        setAction(null)
        setError('Chưa xác minh được kết quả thao tác trước. Vui lòng kiểm tra lại hồ sơ trước khi tiếp tục.')
      } else if (value instanceof ApiError && (value.status === 409 || value.code === 'CANCELLATION_STALE_REVISION')) {
        setAction(null)
        setError(value.code === 'CANCELLATION_STALE_REVISION'
          ? 'Yêu cầu đã thay đổi phiên bản. Vui lòng xem lại trạng thái mới nhất trước khi quyết định.'
          : value.message)
        onChanged()
      } else {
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
      const actorId = access.userId
      const decidedBySelf = Boolean(actorId && (latest.decidedBy === actorId || latest.verifiedBy === actorId))
      setUnknownDecision(null)

      if (latest.revision === unknownDecision.revision && latest.status === item.status) {
        setFeedback({
          tone: 'warning',
          message: 'Hệ thống chưa ghi nhận thay đổi cho yêu cầu này. Bạn có thể kiểm tra lại và thao tác nếu vẫn cần.',
        })
      } else if (
        (unknownDecision.action === 'approve' && latest.status === 'COMPLETED' && decidedBySelf)
        || (unknownDecision.action === 'reject' && latest.status === 'REJECTED' && decidedBySelf)
        || (unknownDecision.action === 'verify' && latest.status === 'PENDING_FINANCE' && decidedBySelf)
        || (unknownDecision.action === 'withdraw' && latest.status === 'WITHDRAWN' && decidedBySelf)
      ) {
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
  const [intentState, setIntentState] = useState<{ scope: string; value: StoredStaffIntent | null }>(() => ({
    scope: pendingStorageKey,
    value: readStaffIntent(pendingStorageKey),
  }))
  const storedIntent = intentState.scope === pendingStorageKey ? intentState.value : readStaffIntent(pendingStorageKey)
  const setStoredIntent = (value: StoredStaffIntent | null) => setIntentState({ scope: pendingStorageKey, value })
  const [readbackChecked, setReadbackChecked] = useState(false)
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
  const hasUnknownRequest = storedIntent?.state === 'unknown'
  const canRequest = canCreate && Boolean(query.data) && !query.loading && !query.error
    && !active && bookingStatus !== 'Cancelled'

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
    const reasonHash = hashNormalizedReason(normalizedReason)
    const canReuse = storedIntent
      && !storedIntent.legacyKeyOnly
      && storedIntent.scenario === scenario
      && (storedIntent.issueId ?? undefined) === normalizedIssue
      && storedIntent.reasonHash === reasonHash
    const intent: StoredStaffIntent = canReuse
      ? { ...storedIntent, state: 'pending' }
      : {
          key: crypto.randomUUID(),
          scenario,
          issueId: normalizedIssue,
          reasonHash,
          state: 'pending',
        }
    setStoredIntent(intent)
    writeStaffIntent(pendingStorageKey, intent)
    try {
      const saved = await cancellationApi.request(
        bookingId,
        { scenario, reason: normalizedReason, issueId: normalizedIssue },
        intent.key,
      )
      writeStaffIntent(pendingStorageKey, null)
      setStoredIntent(null)
      setReadbackChecked(false)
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
        const unknownIntent: StoredStaffIntent = { ...intent, state: 'unknown' }
        setStoredIntent(unknownIntent)
        writeStaffIntent(pendingStorageKey, unknownIntent)
        setReadbackChecked(false)
        setConfirmOpen(false)
        setError('Chưa xác minh được kết quả thao tác trước. Vui lòng kiểm tra lại hồ sơ trước khi tiếp tục.')
      } else {
        writeStaffIntent(pendingStorageKey, null)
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

  async function verifyUnknownRequest() {
    if (lock.current || !storedIntent) return
    lock.current = true
    setBusy(true)
    setError('')
    try {
      const fresh = await cancellationApi.history(bookingId)
      query.retry()
      const freshActive = fresh.find(item => item.status === 'PENDING_OPS' || item.status === 'PENDING_FINANCE')
      if (freshActive) {
        writeStaffIntent(pendingStorageKey, null)
        setStoredIntent(null)
        setReadbackChecked(false)
        setMessage(`Đã xác minh: yêu cầu hủy đang hoạt động (${statusLabels[freshActive.status]}). Không cần tạo mới.`)
        onChanged()
      } else {
        setReadbackChecked(true)
        setMessage('Chưa thấy yêu cầu hủy đang mở trên hệ thống. Xác nhận đã đối chiếu để mở khóa biểu mẫu.')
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
          <p>Chưa xác minh được kết quả thao tác trước. Vui lòng kiểm tra lại hồ sơ trước khi tiếp tục.</p>
          <div className={styles.actions}>
            <Button tone="secondary" size="compact" autoWidth busy={busy} disabled={busy} onClick={() => void verifyUnknownRequest()}>
              Kiểm tra lại lịch sử hủy
            </Button>
            {readbackChecked && (
              <Button
                tone="secondary"
                size="compact"
                autoWidth
                disabled={busy}
                onClick={() => {
                  writeStaffIntent(pendingStorageKey, null)
                  setStoredIntent(null)
                  setReadbackChecked(false)
                  setError('')
                }}
              >
                Đã đối chiếu, mở khóa biểu mẫu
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
