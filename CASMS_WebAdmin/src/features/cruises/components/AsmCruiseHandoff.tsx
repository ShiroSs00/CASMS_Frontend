import { useCallback, useId, useMemo, useRef, useState } from 'react'
import { ApiError, apiRequest, useReadQuery } from '@/shared/api'
import { useSessionAccess } from '@/shared/auth'
import { cruisePackageApi } from '@/domain/cruise-package'
import { Badge, Button, Empty, Field, Loading, Notice, Panel } from '@/shared/ui'
import { businessErrorMessage } from '@/shared/api/business-errors'
import { parsePackageBenefitUnboundErrors } from '../staffing/v2-workflow'
import type { CruiseWorkTask } from './CruiseWorkHandoff'
import type { AsmWorkspaceTab } from './AsmCruiseOverview'
import styles from './AsmCruiseWorkspace.module.css'

type CompletionIssue = { code: string; kind: string; id: string; message: string }
type ProgramContextData = {
  planStatus: string
  unifiedPackageReview?: boolean
  mayConfigure?: boolean
  completionIssues?: CompletionIssue[]
}

const taskStatusLabels: Record<CruiseWorkTask['status'], string> = {
  PENDING: 'Chờ tiếp nhận',
  IN_PROGRESS: 'Đang chuẩn bị',
  COMPLETED: 'Đã bàn giao',
  RETURNED: 'Cần bổ sung',
}

const taskStatusTones: Record<CruiseWorkTask['status'], 'neutral' | 'warning' | 'success'> = {
  PENDING: 'neutral',
  IN_PROGRESS: 'warning',
  COMPLETED: 'success',
  RETURNED: 'warning',
}

function resolveIssueTarget(issue: CompletionIssue): { tab: AsmWorkspaceTab; label: string; offerId?: string } | null {
  const kind = issue.kind.toUpperCase()
  const code = issue.code.toUpperCase()
  if (kind.includes('LOCATION') || code.includes('LOCATION') || code.includes('DECK')) {
    return { tab: 'locations', label: 'Mở Bố trí dịch vụ' }
  }
  if (kind.includes('OFFER') || kind.includes('PACKAGE') || code.includes('PRICE') || code.includes('PACKAGE')) {
    return { tab: 'packages', label: 'Mở Gói và quyền lợi', offerId: issue.id || undefined }
  }
  if (kind.includes('ACTIVITY') || kind.includes('EXCURSION') || kind.includes('SERVICE')) {
    return { tab: 'program', label: 'Mở Chương trình' }
  }
  return null
}

export function AsmCruiseHandoff({
  cruiseId,
  task,
  onNavigateTab,
  onChanged,
}: {
  cruiseId: string
  task: CruiseWorkTask
  onNavigateTab: (tab: AsmWorkspaceTab, extra?: { offerId?: string }) => void
  onChanged: () => void
}) {
  const access = useSessionAccess()
  const fieldId = useId()
  const [responseText, setResponseText] = useState('')
  const [busy, setBusy] = useState(false)
  const [mutationError, setMutationError] = useState<Error | null>(null)
  const lock = useRef(false)

  const programContext = useReadQuery(
    `asm-handoff-context:${access.userId}:${cruiseId}:${task.revision}`,
    useCallback(
      signal => apiRequest<ProgramContextData>(`/cruise-work/${encodeURIComponent(cruiseId)}/program-context`, { signal }),
      [cruiseId],
    ),
  )

  const canReadOffers = access.has('TOUR_PACKAGE_MANAGE')
  const offersQuery = useReadQuery(
    `asm-handoff-offers:${access.userId}:${cruiseId}:${task.revision}:${canReadOffers}`,
    useCallback(
      signal => (canReadOffers ? cruisePackageApi.offers(cruiseId, signal) : Promise.resolve([])),
      [canReadOffers, cruiseId],
    ),
  )

  const completionIssues = useMemo(
    () => programContext.data?.completionIssues ?? [],
    [programContext.data?.completionIssues],
  )

  const offerReminders = useMemo(() => {
    const offers = offersQuery.data ?? []
    const items: { id: string; message: string; offerId: string }[] = []
    for (const item of offers) {
      const activePrices = item.prices.filter(
        p => p.templateVersionId === item.offer.templateVersionId && p.offerCommercialRevision === item.offer.commercialRevision,
      )
      if (activePrices.length === 0) {
        items.push({
          id: `no-price:${item.offer.id}`,
          message: `Gói "${item.template.version.name}" (${item.offer.logicalCategory}) chưa có phiên bản giá.`,
          offerId: item.offer.id,
        })
      } else if (activePrices.every(p => p.status === 'DRAFT')) {
        items.push({
          id: `draft-price:${item.offer.id}`,
          message: `Gói "${item.template.version.name}" (${item.offer.logicalCategory}) mới có giá nháp, chưa gửi phiên bản giá.`,
          offerId: item.offer.id,
        })
      }
    }
    return items
  }, [offersQuery.data])

  const parsedErrors = parsePackageBenefitUnboundErrors(mutationError, offersQuery.data)

  async function submitAction(action: 'ACCEPT' | 'COMPLETE' | 'RETURN') {
    if (lock.current) return
    if (action === 'COMPLETE' && !responseText.trim()) return
    if (action === 'RETURN' && !responseText.trim()) return
    lock.current = true
    setBusy(true)
    setMutationError(null)
    try {
      await apiRequest(`/cruise-work/${encodeURIComponent(cruiseId)}/ASM`, {
        method: 'PUT',
        body: {
          action,
          revision: task.revision,
          response: responseText.trim(),
        },
      })
      setResponseText('')
      programContext.retry()
      offersQuery.retry()
      onChanged()
    } catch (cause) {
      setMutationError(cause instanceof Error ? cause : new Error('Chưa gửi được phản hồi bàn giao.'))
      if (cause instanceof ApiError && cause.code === 'HANDOFF_CHANGED') {
        programContext.retry()
        onChanged()
      }
    } finally {
      lock.current = false
      setBusy(false)
    }
  }

  return (
    <div className={styles.tabPanel}>
      <Panel title="Trạng thái bàn giao chương trình">
        <div className={styles.actionsRow}>
          <Badge label={taskStatusLabels[task.status]} tone={taskStatusTones[task.status]} />
          {task.assignee && <span>Phụ trách: <strong>{task.assignee}</strong></span>}
          {programContext.data && (
            <Badge
              label={programContext.data.mayConfigure ? 'Đang được phép chỉnh sửa' : 'Đã khóa chỉnh sửa'}
              tone={programContext.data.mayConfigure ? 'info' : 'neutral'}
            />
          )}
        </div>

        {task.status === 'RETURNED' && task.response && (
          <Notice tone="warning" title="Yêu cầu bổ sung">
            <p>{task.response}</p>
          </Notice>
        )}

        {task.status === 'COMPLETED' && task.response && (
          <Notice tone="success" title="Đã hoàn tất bàn giao">
            <p>{task.response}</p>
          </Notice>
        )}

        {task.canAccept && (
          <div className={styles.actionsRow}>
            <Button busy={busy} autoWidth onClick={() => void submitAction('ACCEPT')}>
              Tiếp nhận yêu cầu
            </Button>
          </div>
        )}
      </Panel>

      <Panel title="Kiểm tra điều kiện bàn giao">
        {programContext.loading && !programContext.data && (
          <Loading label="Đang kiểm tra điều kiện hoàn tất từ máy chủ…" />
        )}

        {programContext.error && (
          <Notice tone="warning" title="Chưa xác minh được điều kiện từ máy chủ">
            <p>{programContext.error.message}</p>
            <Button tone="secondary" size="compact" autoWidth onClick={programContext.retry}>
              Tải lại kiểm tra
            </Button>
          </Notice>
        )}

        {programContext.data && completionIssues.length === 0 && (
          <Empty title="Không có điều kiện chặn từ máy chủ">
            <p>Các thành phần chương trình theo kiểm tra hiện tại đã đáp ứng điều kiện bàn giao.</p>
          </Empty>
        )}

        {programContext.data && completionIssues.length > 0 && (
          <Notice tone="error" title={`Cần xử lý ${completionIssues.length} điều kiện bắt buộc trước khi bàn giao`}>
            <ul className={styles.blockerList}>
              {completionIssues.map((issue, idx) => {
                const target = resolveIssueTarget(issue)
                return (
                  <li key={`${issue.code}:${issue.id}:${idx}`} className={styles.blockerItem}>
                    <div className={styles.blockerText}>
                      <strong>{businessErrorMessage(issue.code, issue.message)}</strong>
                    </div>
                    {target && (
                      <Button
                        tone="secondary"
                        size="compact"
                        autoWidth
                        onClick={() => onNavigateTab(target.tab, target.offerId ? { offerId: target.offerId } : undefined)}
                      >
                        {target.label} →
                      </Button>
                    )}
                  </li>
                )
              })}
            </ul>
          </Notice>
        )}

        {offerReminders.length > 0 && (
          <Notice tone="info" title="Nội dung cần kiểm tra trước khi bàn giao">
            <p>Các mục sau không tự động chặn bàn giao nhưng nên hoàn tất trước khi chuyển bước tiếp theo:</p>
            <ul className={styles.blockerList}>
              {offerReminders.map(reminder => (
                <li key={reminder.id} className={styles.blockerItem}>
                  <span className={styles.blockerText}>{reminder.message}</span>
                  <Button
                    tone="secondary"
                    size="compact"
                    autoWidth
                    onClick={() => onNavigateTab('packages', { offerId: reminder.offerId })}
                  >
                    Kiểm tra gói →
                  </Button>
                </li>
              ))}
            </ul>
          </Notice>
        )}
      </Panel>

      {task.canRespond && (
        <Panel title="Gửi kết quả bàn giao">
          <Field htmlFor={fieldId} label="Tóm tắt kết quả bàn giao *">
            <textarea
              id={fieldId}
              rows={4}
              maxLength={2000}
              required
              disabled={busy}
              placeholder="VD: Đã hoàn tất gói du thuyền, phiên bản giá, lịch hoạt động, tour bờ và đề nghị bố trí dịch vụ."
              value={responseText}
              onChange={event => setResponseText(event.target.value)}
            />
          </Field>

          {mutationError && (
            <Notice tone="error" title="Chưa thể gửi bàn giao">
              <p>{mutationError.message}</p>
              {parsedErrors.unboundGroups.length > 0 && (
                <ul>
                  {parsedErrors.unboundGroups.map(group => (
                    <li key={group.key}>
                      <strong>{group.packageName}</strong>
                      <ul>
                        {group.items.map((item, idx) => (
                          <li key={item.benefitId ?? `${group.key}:${idx}`}>{item.message}</li>
                        ))}
                      </ul>
                      <Button
                        tone="secondary"
                        size="compact"
                        autoWidth
                        onClick={() => onNavigateTab('packages', group.offerId ? { offerId: group.offerId } : undefined)}
                      >
                        Mở Gói và quyền lợi →
                      </Button>
                    </li>
                  ))}
                </ul>
              )}
              {parsedErrors.otherIssues.length > 0 && (
                <ul>
                  {parsedErrors.otherIssues.map(issue => (
                    <li key={issue}>{issue}</li>
                  ))}
                </ul>
              )}
              {mutationError instanceof ApiError && mutationError.code === 'HANDOFF_CHANGED' && (
                <Button tone="secondary" size="compact" autoWidth onClick={onChanged}>
                  Tải lại yêu cầu mới nhất
                </Button>
              )}
            </Notice>
          )}

          <div className={styles.actionsRow}>
            <Button
              autoWidth
              busy={busy}
              disabled={!responseText.trim()}
              onClick={() => void submitAction('COMPLETE')}
            >
              {task.staffingStatus === 'PENDING_ASM' ? 'Hoàn tất chương trình' : 'Gửi kết quả bàn giao'}
            </Button>
            <Button
              tone="secondary"
              autoWidth
              disabled={busy || !responseText.trim()}
              onClick={() => void submitAction('RETURN')}
            >
              Trả lại yêu cầu bổ sung
            </Button>
          </div>
        </Panel>
      )}
    </div>
  )
}
