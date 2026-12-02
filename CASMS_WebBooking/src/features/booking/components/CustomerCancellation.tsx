import { useCallback, useEffect, useRef, useState } from 'react'
import { ApiError, useReadQuery } from '@/shared/api'
import { useSessionAccess } from '@/shared/auth'
import { mutationOutcomeUnknown } from '@/shared/lib/mutation-outcome'
import { Badge, Button, Field, Modal, Notice, Panel } from '@/shared/ui'
import { cancellationApi, type CancellationCase, type CancellationStatus } from '../api/cancellation-api'
import { bookingWhen } from '../model/real-booking-view'
import styles from './LiveBooking.module.css'

const statusLabel: Record<CancellationStatus, string> = {
  PENDING_OPS: 'Chờ xác minh vận hành',
  PENDING_FINANCE: 'Chờ tài chính duyệt',
  COMPLETED: 'Đã duyệt hủy đặt chỗ',
  REJECTED: 'Từ chối yêu cầu hủy',
  WITHDRAWN: 'Đã rút yêu cầu hủy',
}

const statusTone: Record<CancellationStatus, 'warning' | 'success' | 'error' | 'neutral'> = {
  PENDING_OPS: 'warning',
  PENDING_FINANCE: 'warning',
  COMPLETED: 'success',
  REJECTED: 'error',
  WITHDRAWN: 'neutral',
}

type StoredRequestIntent = {
  key: string
  reasonHash: string
  state: 'pending' | 'unknown'
  createdAt: number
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

function readStoredIntent(storageKey: string): StoredRequestIntent | null {
  try {
    const raw = sessionStorage.getItem(storageKey)
    if (!raw) return null
    const parsed = JSON.parse(raw) as Partial<StoredRequestIntent>
    if (typeof parsed.key === 'string' && parsed.key.trim()
      && typeof parsed.reasonHash === 'string'
      && (parsed.state === 'pending' || parsed.state === 'unknown')) {
      return {
        key: parsed.key,
        reasonHash: parsed.reasonHash,
        state: parsed.state,
        createdAt: typeof parsed.createdAt === 'number' ? parsed.createdAt : Date.now(),
      }
    }
    return null
  } catch {
    return null
  }
}

function writeStoredIntent(storageKey: string, intent: StoredRequestIntent | null) {
  try {
    if (intent) sessionStorage.setItem(storageKey, JSON.stringify(intent))
    else sessionStorage.removeItem(storageKey)
  } catch {
    // sessionStorage unavailable
  }
}

function requestReplayMessage(item: CancellationCase): string {
  if (item.status === 'COMPLETED') return 'Đã duyệt hủy đặt chỗ và cập nhật trạng thái đặt chỗ.'
  if (item.status === 'PENDING_OPS') return 'Yêu cầu hủy đang chờ bộ phận vận hành xác minh. Đặt chỗ chưa được hủy theo yêu cầu này.'
  if (item.status === 'PENDING_FINANCE') return 'Yêu cầu hủy đang được xem xét. Đặt chỗ chưa được hủy theo yêu cầu này.'
  if (item.status === 'REJECTED') {
    return item.decisionReason
      ? `Yêu cầu hủy trước đó đã bị từ chối: ${item.decisionReason}`
      : 'Yêu cầu hủy trước đó đã bị từ chối. Đặt chỗ vẫn giữ nguyên trạng thái hiện hành.'
  }
  return 'Yêu cầu hủy trước đó đã được rút lại. Đặt chỗ chưa bị hủy.'
}

function CancellationStepper({ item }: { item: CancellationCase }) {
  const isPending = item.status === 'PENDING_OPS' || item.status === 'PENDING_FINANCE'
  const isCompleted = item.status === 'COMPLETED'
  const isRejected = item.status === 'REJECTED'
  const isWithdrawn = item.status === 'WITHDRAWN'

  const reviewText = item.status === 'PENDING_OPS'
    ? 'Bộ phận vận hành đang xác minh sự cố liên quan.'
    : item.status === 'PENDING_FINANCE'
      ? 'Bộ phận tài chính đang xem xét yêu cầu của bạn.'
      : isWithdrawn
        ? 'Yêu cầu đã được rút trước khi có quyết định.'
        : 'Bộ phận tài chính đã hoàn tất xem xét.'

  const decisionText = isCompleted
    ? 'Đã duyệt hủy đặt chỗ và cập nhật trạng thái đặt chỗ.'
    : isRejected
      ? (item.decisionReason ? `Từ chối: ${item.decisionReason}` : 'Yêu cầu đã bị từ chối.')
      : isWithdrawn
        ? 'Bạn đã rút yêu cầu hủy này.'
        : 'Chưa có quyết định.'

  const stepStyle = (state: 'done' | 'active' | 'idle' | 'danger') => ({
    display: 'grid',
    gridTemplateColumns: '20px 1fr',
    gap: '10px',
    alignItems: 'start',
    paddingBlock: '6px',
    color: state === 'idle' ? 'var(--text-secondary, #506777)' : 'var(--brand-navy, #0b2a4a)',
  })

  const dotStyle = (state: 'done' | 'active' | 'idle' | 'danger') => ({
    width: '18px',
    height: '18px',
    borderRadius: '999px',
    display: 'inline-flex',
    alignItems: 'center',
    justifyContent: 'center',
    fontSize: '11px',
    fontWeight: 700,
    marginTop: '2px',
    border: '2px solid',
    borderColor: state === 'done'
      ? 'var(--status-success, #167347)'
      : state === 'active'
        ? 'var(--status-warning, #a15c07)'
        : state === 'danger'
          ? 'var(--status-danger, #b42318)'
          : 'var(--border-default, #94a3b8)',
    color: state === 'done'
      ? 'var(--status-success, #167347)'
      : state === 'active'
        ? 'var(--status-warning, #a15c07)'
        : state === 'danger'
          ? 'var(--status-danger, #b42318)'
          : 'var(--text-secondary, #64748b)',
  })

  return (
    <ol aria-label="Tiến trình xử lý yêu cầu hủy" style={{ listStyle: 'none', margin: '12px 0', padding: 0, display: 'grid', gap: '4px' }}>
      <li style={stepStyle('done')}>
        <span aria-hidden="true" style={dotStyle('done')}>✓</span>
        <div>
          <strong>Đã gửi yêu cầu</strong>
          <div style={{ fontSize: '13px', color: 'var(--text-secondary, #506777)' }}>
            Hệ thống đã tiếp nhận yêu cầu hủy lúc {bookingWhen(item.requestedAt)}.
          </div>
        </div>
      </li>
      <li style={stepStyle(isPending ? 'active' : isWithdrawn ? 'idle' : 'done')}>
        <span aria-hidden="true" style={dotStyle(isPending ? 'active' : isWithdrawn ? 'idle' : 'done')}>
          {isPending ? '◔' : isWithdrawn ? '–' : '✓'}
        </span>
        <div>
          <strong>Đang xem xét</strong>
          <div style={{ fontSize: '13px', color: 'var(--text-secondary, #506777)' }}>{reviewText}</div>
        </div>
      </li>
      <li style={stepStyle(isCompleted ? 'done' : isRejected ? 'danger' : 'idle')}>
        <span aria-hidden="true" style={dotStyle(isCompleted ? 'done' : isRejected ? 'danger' : 'idle')}>
          {isCompleted ? '✓' : isRejected ? '!' : '•'}
        </span>
        <div>
          <strong>Kết quả xét duyệt</strong>
          <div style={{ fontSize: '13px', color: 'var(--text-secondary, #506777)' }}>{decisionText}</div>
        </div>
      </li>
    </ol>
  )
}

export function CustomerCancellation({
  bookingId,
  bookingStatus,
  departureDatetime,
  onBookingReload,
}: {
  bookingId: string
  bookingStatus: string
  departureDatetime?: string | null
  onBookingReload?: () => void
}) {
  const access = useSessionAccess()
  const enabled = access.status === 'ready' && access.roles.includes('PASSENGER') && Boolean(access.userId)
  const storageKey = `ocevie.passenger.cancel.v1:${access.userId ?? ''}:${bookingId}`
  const query = useReadQuery(
    `customer-cancellations:${access.userId ?? ''}:${bookingId}:${enabled}`,
    useCallback(signal => (enabled ? cancellationApi.history(bookingId, signal) : Promise.resolve(null)), [bookingId, enabled]),
  )

  const [nowMs, setNowMs] = useState(() => Date.now())
  useEffect(() => {
    const timer = window.setInterval(() => setNowMs(Date.now()), 60_000)
    return () => window.clearInterval(timer)
  }, [])

  const [reason, setReason] = useState('')
  const [confirmOpen, setConfirmOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const [intentState, setIntentState] = useState<{ scope: string; value: StoredRequestIntent | null }>(() => ({
    scope: storageKey,
    value: readStoredIntent(storageKey),
  }))
  const storedIntent = intentState.scope === storageKey ? intentState.value : readStoredIntent(storageKey)
  const setStoredIntent = (value: StoredRequestIntent | null) => setIntentState({ scope: storageKey, value })
  const [unknownWithdraw, setUnknownWithdraw] = useState<{ caseId: string; revision: number } | null>(null)
  const [readbackChecked, setReadbackChecked] = useState(false)
  const lock = useRef(false)

  if (!enabled) return null
  if (query.error instanceof ApiError && (query.error.status === 403 || query.error.status === 404)) return null

  const items = query.data ?? []
  const active = items.find(item => item.status === 'PENDING_OPS' || item.status === 'PENDING_FINANCE')
  const latest = active ?? items[0] ?? null
  const departed = departureDatetime ? Date.parse(departureDatetime) <= nowMs : false
  const hasUnknownRequest = storedIntent?.state === 'unknown'
  const canRequestNew = Boolean(query.data) && !query.loading && !query.error
    && !active && bookingStatus !== 'Cancelled' && !departed && !unknownWithdraw

  async function submitNewRequest() {
    if (lock.current || !canRequestNew || hasUnknownRequest) return
    const normalized = reason.trim()
    if (!normalized) {
      setError('Nhập lý do hủy đặt chỗ.')
      return
    }
    lock.current = true
    setBusy(true)
    setError('')
    setMessage('')
    const hash = hashNormalizedReason(normalized)
    const intent: StoredRequestIntent = storedIntent && storedIntent.reasonHash === hash
      ? { ...storedIntent, state: 'pending' }
      : { key: crypto.randomUUID(), reasonHash: hash, state: 'pending', createdAt: Date.now() }
    setStoredIntent(intent)
    writeStoredIntent(storageKey, intent)
    try {
      const saved = await cancellationApi.request(bookingId, normalized, intent.key)
      writeStoredIntent(storageKey, null)
      setStoredIntent(null)
      setReadbackChecked(false)
      setReason('')
      setConfirmOpen(false)
      setMessage(requestReplayMessage(saved))
      query.retry()
      if (saved.status === 'COMPLETED') onBookingReload?.()
    } catch (value) {
      if (mutationOutcomeUnknown(value)) {
        const unknownIntent: StoredRequestIntent = { ...intent, state: 'unknown' }
        setStoredIntent(unknownIntent)
        writeStoredIntent(storageKey, unknownIntent)
        setReadbackChecked(false)
        setConfirmOpen(false)
        setError('Chưa xác minh được kết quả thao tác trước. Vui lòng kiểm tra lại hồ sơ trước khi tiếp tục.')
      } else {
        writeStoredIntent(storageKey, null)
        setStoredIntent(null)
        setError(value instanceof Error ? value.message : 'Chưa gửi được yêu cầu hủy.')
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
        writeStoredIntent(storageKey, null)
        setStoredIntent(null)
        setReadbackChecked(false)
        setMessage('Đã tìm thấy yêu cầu hủy đang xử lý trên hệ thống. Không cần gửi lại.')
      } else {
        setReadbackChecked(true)
        setMessage('Chưa thấy yêu cầu hủy đang mở trên hệ thống. Bạn có thể gửi lại cùng nội dung hoặc mở khóa để nhập mới.')
      }
    } catch (value) {
      setError(value instanceof Error ? value.message : 'Chưa kiểm tra được lịch sử yêu cầu hủy. Vui lòng thử lại.')
    } finally {
      lock.current = false
      setBusy(false)
    }
  }

  async function submitWithdraw(target: CancellationCase) {
    if (lock.current || unknownWithdraw) return
    lock.current = true
    setBusy(true)
    setError('')
    setMessage('')
    try {
      const saved = await cancellationApi.withdraw(target.caseId, target.revision, bookingId)
      setUnknownWithdraw(null)
      setMessage(saved.status === 'WITHDRAWN'
        ? 'Đã rút yêu cầu hủy đặt chỗ.'
        : requestReplayMessage(saved))
      query.retry()
    } catch (value) {
      if (mutationOutcomeUnknown(value)) {
        setUnknownWithdraw({ caseId: target.caseId, revision: target.revision })
        setError('Chưa xác minh được kết quả thao tác trước. Vui lòng kiểm tra lại hồ sơ trước khi tiếp tục.')
      } else {
        setError(value instanceof Error ? value.message : 'Chưa rút được yêu cầu hủy.')
        if (value instanceof ApiError && value.status === 409) {
          query.retry()
          onBookingReload?.()
        }
      }
    } finally {
      lock.current = false
      setBusy(false)
    }
  }

  async function verifyUnknownWithdraw() {
    if (lock.current || !unknownWithdraw) return
    lock.current = true
    setBusy(true)
    setError('')
    try {
      const persisted = await cancellationApi.detail(unknownWithdraw.caseId)
      setUnknownWithdraw(null)
      if (persisted.status === 'WITHDRAWN') {
        setMessage('Đã xác minh: yêu cầu hủy đã được rút lại trên hệ thống.')
      } else {
        setMessage(`Trạng thái hiện tại trên hệ thống: ${statusLabel[persisted.status]}.`)
      }
      query.retry()
      if (persisted.status === 'COMPLETED' || persisted.status === 'WITHDRAWN') {
        onBookingReload?.()
      }
    } catch (value) {
      setError(value instanceof Error ? value.message : 'Chưa kiểm tra được trạng thái yêu cầu hủy.')
    } finally {
      lock.current = false
      setBusy(false)
    }
  }

  return (
    <Panel title="Yêu cầu hủy đặt chỗ">
      {query.loading && <p role="status">Đang tải thông tin hủy đặt chỗ…</p>}
      {query.error && (
        <Notice title="Chưa tải được thông tin hủy đặt chỗ" tone="error">
          <Button tone="secondary" size="compact" autoWidth onClick={query.retry}>Thử lại</Button>
        </Notice>
      )}
      {hasUnknownRequest && (
        <Notice title="Chưa xác minh được kết quả gửi yêu cầu" tone="warning">
          <p>Chưa xác minh được kết quả thao tác trước. Vui lòng kiểm tra lại hồ sơ trước khi tiếp tục.</p>
          <div className={styles.actions}>
            <Button tone="secondary" size="compact" autoWidth busy={busy} disabled={busy} onClick={() => void verifyUnknownRequest()}>
              Kiểm tra lại hồ sơ hủy
            </Button>
            {readbackChecked && (
              <Button
                tone="secondary"
                size="compact"
                autoWidth
                disabled={busy}
                onClick={() => {
                  writeStoredIntent(storageKey, null)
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
      {unknownWithdraw && (
        <Notice title="Chưa xác minh được kết quả rút yêu cầu" tone="warning">
          <p>Chưa xác minh được kết quả thao tác trước. Vui lòng kiểm tra lại hồ sơ trước khi tiếp tục.</p>
          <Button tone="secondary" size="compact" autoWidth busy={busy} disabled={busy} onClick={() => void verifyUnknownWithdraw()}>
            Kiểm tra lại trạng thái yêu cầu
          </Button>
        </Notice>
      )}
      {message && <Notice title="Đã cập nhật yêu cầu hủy" tone="success">{message}</Notice>}
      {error && <Notice title="Chưa thực hiện được" tone="error">{error}</Notice>}

      {latest && (
        <div style={{ display: 'grid', gap: '10px', marginBottom: '12px' }}>
          <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}>
            <Badge label={statusLabel[latest.status]} tone={statusTone[latest.status]} />
            <Button
              tone="secondary"
              size="compact"
              autoWidth
              disabled={busy || query.loading}
              onClick={() => { query.retry(); onBookingReload?.() }}
            >
              Làm mới trạng thái
            </Button>
          </div>
          <CancellationStepper item={latest} />
          {active && (
            <Notice title="Đặt chỗ chưa bị hủy ngay" tone="info">
              Yêu cầu hủy đang được xem xét. Đặt chỗ chưa được hủy theo yêu cầu này. Chính sách giữ chỗ hiện hành vẫn được áp dụng.
            </Notice>
          )}
          {latest.status === 'COMPLETED' && (
            <Notice title="Đã duyệt hủy đặt chỗ" tone="success">
              Đã duyệt hủy đặt chỗ và cập nhật trạng thái đặt chỗ. Nếu đặt chỗ có khoản thanh toán đủ điều kiện, yêu cầu hoàn tiền sẽ được chuyển sang bộ phận tài chính xử lý riêng.
            </Notice>
          )}
          <p><strong>Lý do đã gửi:</strong> {latest.reason}</p>
          {latest.decisionReason && latest.status === 'REJECTED' && (
            <Notice title="Lý do từ chối" tone="warning">{latest.decisionReason}</Notice>
          )}
          {active?.allowedActions.includes('withdraw') && (
            <Button
              tone="secondary"
              busy={busy}
              disabled={busy || Boolean(unknownWithdraw)}
              onClick={() => void submitWithdraw(active)}
            >
              Rút yêu cầu hủy
            </Button>
          )}
        </div>
      )}

      {canRequestNew && !hasUnknownRequest && (
        <div className={styles.stack}>
          <Field htmlFor={`customer-cancel-reason-${bookingId}`} label="Lý do yêu cầu hủy">
            <textarea
              id={`customer-cancel-reason-${bookingId}`}
              value={reason}
              disabled={busy}
              onChange={event => {
                setReason(event.target.value)
                setError('')
              }}
            />
          </Field>
          <p className={styles.helper}>
            Việc gửi yêu cầu chưa làm thay đổi đặt chỗ thành trạng thái đã hủy. Chính sách giữ chỗ hiện hành vẫn được áp dụng.
          </p>
          <Button
            tone="secondary"
            busy={busy}
            disabled={busy || !reason.trim()}
            onClick={() => { setError(''); setConfirmOpen(true) }}
          >
            Gửi yêu cầu hủy đặt chỗ
          </Button>
        </div>
      )}

      {!active && bookingStatus !== 'Cancelled' && departed && (
        <p className={styles.helper}>Chuyến khởi hành đã đến giờ xuất bến nên không thể gửi yêu cầu hủy trực tuyến.</p>
      )}

      {items.length > 1 && (
        <details style={{ marginTop: '12px' }}>
          <summary>Lịch sử các yêu cầu hủy trước đó ({items.length})</summary>
          <ul>
            {items.map(item => (
              <li key={item.caseId}>
                <strong>{statusLabel[item.status]}</strong> · {bookingWhen(item.requestedAt)} · {item.reason}
                {item.decisionReason ? ` — ${item.decisionReason}` : ''}
              </li>
            ))}
          </ul>
        </details>
      )}

      {confirmOpen && (
        <Modal
          title="Xác nhận gửi yêu cầu hủy"
          busy={busy}
          onClose={() => { if (!busy) setConfirmOpen(false) }}
          footer={(
            <>
              <Button tone="secondary" disabled={busy} onClick={() => setConfirmOpen(false)}>Quay lại</Button>
              <Button busy={busy} disabled={busy} onClick={() => void submitNewRequest()}>Gửi yêu cầu hủy</Button>
            </>
          )}
        >
          <p>
            Yêu cầu sẽ được chuyển đến bộ phận tài chính xem xét. Việc gửi yêu cầu chưa làm thay đổi đặt chỗ thành trạng thái đã hủy; chính sách giữ chỗ hiện hành vẫn được áp dụng.
          </p>
          <p><strong>Lý do:</strong> {reason.trim()}</p>
          {error && <Notice title="Chưa gửi được yêu cầu" tone="error">{error}</Notice>}
        </Modal>
      )}
    </Panel>
  )
}
