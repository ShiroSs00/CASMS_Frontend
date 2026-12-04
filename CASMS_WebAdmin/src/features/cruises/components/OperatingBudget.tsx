import { useEffect, useId, useRef, useState } from 'react'
import { ApiError } from '@/shared/api'
import { mutationOutcomeUnknown } from '@/shared/lib/mutation-outcome'
import { businessErrorMessage } from '@/shared/api/business-errors'
import { Badge, Button, Field, Notice, useFormChanges } from '@/shared/ui'
import { formatOperatingBudget, operatingBudgetInput, preparationApi, type OperatingBudget as Budget } from '../api/preparation-api'
import styles from './ManagerWorkspace.module.css'

export function OperatingBudget({
  cruiseId,
  budget: sourceBudget,
  loading,
  loadError,
  retry,
  onSaved,
  prioritizeEntry = false,
  readOnly = false,
}: {
  cruiseId: string
  budget: Budget | null
  loading: boolean
  loadError: Error | null
  retry: () => void
  onSaved: () => void
  readOnly?: boolean
  prioritizeEntry?: boolean
}) {
  const [recovered, setRecovered] = useState<{ source: Budget | null; value: Budget } | null>(null)
  const budget = recovered?.source === sourceBudget ? recovered.value : sourceBudget
  const [uncertain, setUncertain] = useState(false)
  const current = !loading && !loadError && !uncertain
  const canEditBudget = !readOnly && current && Boolean(budget?.canEdit)
  const field = useId()
  const [draft, setDraft] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [success, setSuccess] = useState('')
  const lock = useRef(false)
  const input = useRef<HTMLInputElement>(null)
  const entryRequired = prioritizeEntry && canEditBudget && !budget?.amountVnd
  useFormChanges(draft !== null && draft !== (budget?.amountVnd ?? ''), busy || uncertain)
  const explicitEditing = draft !== null
  const editing = explicitEditing || entryRequired
  useEffect(() => {
    if (explicitEditing) input.current?.focus()
  }, [explicitEditing])

  if (loadError instanceof ApiError && loadError.status === 403) return null
  const text = draft?.trim() ?? ''
  const value = operatingBudgetInput(text)

  async function reconcile() {
    if (lock.current) return
    lock.current = true
    setBusy(true)
    try {
      const actual = await preparationApi.operatingBudget(cruiseId)
      setRecovered({ source: sourceBudget, value: actual })
      setUncertain(false)
      setError('')
      setSuccess('Đã đọc lại ngân sách. Kiểm tra số tiền và trạng thái trước khi thao tác tiếp.')
      onSaved()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Chưa đọc lại được ngân sách.')
    } finally { lock.current = false; setBusy(false) }
  }

  return (
    <div id="operating-budget" className={styles.budgetInlineCard} aria-label="Ngân sách vận hành">
      {loading && (
        <p className={styles.sectionMeta} role="status">
          Đang tải ngân sách…
        </p>
      )}
      {loadError && (
        <Notice tone="error" title="Chưa tải được ngân sách">
          <Button tone="secondary" onClick={retry}>
            Thử lại
          </Button>
        </Notice>
      )}
      {budget && !editing && (
        <div className={styles.budgetSummaryRow}>
          <div className={styles.budgetAmountGroup}>
            <strong className={styles.budgetAmount}>
              {budget.amountVnd ? formatOperatingBudget(budget.amountVnd) : 'Chưa nhập ngân sách'}
            </strong>
            {!prioritizeEntry && <Badge
              label={!budget.amountVnd ? 'Cần nhập dự kiến' : {
                DRAFT: 'Đã lưu dự kiến', SUBMITTED: 'Hồ sơ đang chờ duyệt',
                APPROVED: 'Hồ sơ đã được duyệt', REJECTED: 'Hồ sơ cần điều chỉnh', WITHDRAWN: 'Hồ sơ đã rút', REVISION_REQUESTED: 'Cần chỉnh hồ sơ',
              }[budget.status]}
              tone={budget.status === 'APPROVED' ? 'success' : budget.status === 'DRAFT' && budget.amountVnd ? 'neutral' : 'warning'}
            />}
            {budget.rejectionReason && <span className={styles.sectionMeta}>{budget.rejectionReason}</span>}
            {budget.amountVnd && (
              <span className={styles.sectionMeta}>Chưa gồm thuế và phí cảng</span>
            )}
          </div>
          <div className={styles.budgetActions}>
            {canEditBudget && (
              <Button
                tone="secondary"
                size="compact"
                autoWidth
                disabled={busy || !current}
                onClick={() => {
                  setDraft(budget.amountVnd ?? '')
                  setError('')
                  setSuccess('')
                }}
              >
                {budget.amountVnd ? 'Điều chỉnh ngân sách' : 'Nhập ngân sách'}
              </Button>
            )}
          </div>
        </div>
      )}
      {canEditBudget && editing && (
        <form
          className={styles.budgetEditor}
          noValidate
          onSubmit={async event => {
            event.preventDefault()
            if (!budget || !canEditBudget || !value || value === budget.amountVnd || lock.current) return
            lock.current = true
            setBusy(true)
            setError('')
            setSuccess('')
            try {
              await preparationApi.saveOperatingBudget(cruiseId, budget.revision, value)
              setDraft(null)
              setSuccess('Đã lưu ngân sách vận hành dự kiến.')
              onSaved()
            } catch (cause) {
      if (mutationOutcomeUnknown(cause)) setUncertain(true)
              if (cause instanceof ApiError && cause.status === 409) retry()
              setError(
                cause instanceof ApiError && cause.status === 409
                  ? 'Chuyến vừa được cập nhật. Kiểm tra ngân sách mới nhất rồi lưu lại.'
                  : cause instanceof ApiError
                    ? businessErrorMessage(cause.code, cause.message)
                    : 'Chưa lưu được ngân sách. Vui lòng thử lại.',
              )
            } finally {
              lock.current = false
              setBusy(false)
            }
          }}
        >
          <Field
            htmlFor={field}
            label="Số tiền ngân sách vận hành dự kiến (VND) *"
            hint={value ? formatOperatingBudget(value) : 'Số tiền VND nguyên dương, tối đa 18 chữ số.'}
            error={text && !value ? 'Nhập số tiền nguyên lớn hơn 0, tối đa 18 chữ số.' : undefined}
          >
            <div className={styles.budgetInputAction}><input
              id={field}
              inputMode="numeric"
              ref={input}
              value={draft ?? ''}
              maxLength={24}
              required
              disabled={busy || !current}
              onChange={event => setDraft(event.target.value)}
            /><Button type="submit" autoWidth busy={busy} disabled={!canEditBudget || !value || value === budget?.amountVnd}>Lưu ngân sách</Button></div>
          </Field>
          <div className={styles.budgetActions}>
            {!entryRequired && <Button
              type="button"
              tone="secondary"
              autoWidth
              disabled={busy || !current}
              onClick={() => {
                setDraft(null)
                setError('')
              }}
            >
              Hủy
            </Button>}
          </div>
        </form>
      )}
      {uncertain && <Notice tone="warning" title="Chưa xác định kết quả cập nhật">
        <p>Đọc lại ngân sách đã lưu trước khi gửi tiếp. Nội dung đang nhập được giữ nguyên.</p>
        <Button tone="secondary" busy={busy} onClick={()=>void reconcile()}>Đối chiếu ngân sách</Button>
      </Notice>}
      {success && (
        <Notice tone="success" title="Đã cập nhật ngân sách">
          {success}
        </Notice>
      )}
      {error && (
        <Notice tone="error" title="Không thể cập nhật ngân sách">
          {error}
        </Notice>
      )}
    </div>
  )
}
