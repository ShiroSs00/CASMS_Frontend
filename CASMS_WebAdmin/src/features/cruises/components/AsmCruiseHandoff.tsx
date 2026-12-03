import { useCallback, useId, useMemo, useRef, useState } from 'react'
import { ApiError, apiRequest, useReadQuery } from '@/shared/api'
import { useSessionAccess } from '@/shared/auth'
import { cruisePackageApi } from '@/domain/cruise-package'
import { Badge, Button, Field, Loading, Notice, useUnsavedFormGuard } from '@/shared/ui'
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

function staffInitials(name: string): string {
  const parts = name.replace(/[_.-]+/g, ' ').trim().split(/\s+/).filter(Boolean)
  if (parts.length >= 2) return `${parts[0][0]}${parts[1][0]}`.toUpperCase()
  return name.slice(0, 2).toUpperCase()
}

function resolveIssueTarget(issue: CompletionIssue): { tab: AsmWorkspaceTab; label: string; offerId?: string } | null {
  const kind = issue.kind.toUpperCase()
  const code = issue.code.toUpperCase()
  if (kind.includes('LOCATION') || code.includes('LOCATION') || code.includes('DECK')) {
    return { tab: 'locations', label: 'Mở Đề nghị bố trí' }
  }
  if (kind.includes('OFFER') || kind.includes('PACKAGE') || code.includes('PRICE') || code.includes('PACKAGE')) {
    return { tab: 'packages', label: 'Mở Gói và giá', offerId: issue.id || undefined }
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
  const guard = useUnsavedFormGuard(Boolean(responseText.trim()), busy)

  const isCompleted = task.status === 'COMPLETED'

  const programContext = useReadQuery(
    `asm-handoff-context:${access.userId}:${cruiseId}:${task.revision}:${isCompleted}`,
    useCallback(
      signal => (isCompleted
        ? Promise.resolve(null)
        : apiRequest<ProgramContextData>(`/cruise-work/${encodeURIComponent(cruiseId)}/program-context`, { signal })),
      [cruiseId, isCompleted],
    ),
  )

  const canReadOffers = !isCompleted && access.has('TOUR_PACKAGE_MANAGE')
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

  const contextVerified = Boolean(
    programContext.data
    && Array.isArray(programContext.data.completionIssues)
    && !programContext.loading
    && !programContext.refreshing
    && !programContext.error,
  )

  const canCompleteNow = Boolean(
    task.canRespond
    && contextVerified
    && completionIssues.length === 0
    && responseText.trim().length > 0
    && !busy,
  )

  const canReturnNow = Boolean(
    task.canRespond
    && responseText.trim().length > 0
    && !busy,
  )

  async function submitAction(action: 'ACCEPT' | 'COMPLETE' | 'RETURN') {
    if (lock.current) return
    if (action === 'COMPLETE' && !canCompleteNow) return
    if (action === 'RETURN' && !canReturnNow) return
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

  if (isCompleted) {
    return (
      <div className={styles.tabPanel}>
        <div className={styles.dossierBox}>
          <div className={styles.dossierHeader}>
            <h2 className={styles.dossierTitle}>Hồ sơ bàn giao</h2>
            <span className={styles.readOnlyTag}>Đã khóa chỉnh sửa</span>
          </div>

          {task.assignee && (
            <div className={styles.avatarRow}>
              <span className={styles.avatarBadge} aria-hidden="true">{staffInitials(task.assignee)}</span>
              <span>Người thực hiện: <strong>{task.assignee}</strong></span>
            </div>
          )}

          <div>
            <span className={styles.summaryLabel}>Nội dung bàn giao</span>
            <p className={styles.briefText}>{task.response || 'Không có ghi chú bổ sung.'}</p>
          </div>
        </div>
      </div>
    )
  }

  return (
    <div className={styles.tabPanel}>
      {guard.prompt}
      {task.status === 'RETURNED' && task.response && (
        <Notice tone="warning" title="Yêu cầu bổ sung">
          <p>{task.response}</p>
        </Notice>
      )}

      {task.canAccept && (
        <div className={styles.dossierBox}>
          <div className={styles.dossierHeader}>
            <h2 className={styles.dossierTitle}>Chờ tiếp nhận yêu cầu</h2>
            <Button busy={busy} size="compact" autoWidth onClick={() => void submitAction('ACCEPT')}>
              Tiếp nhận yêu cầu
            </Button>
          </div>
          <p className={styles.mutedNote}>Tiếp nhận yêu cầu chuẩn bị trước khi kiểm tra điều kiện và bàn giao.</p>
        </div>
      )}

      <section className={styles.sectionBlock} aria-label="Điều kiện bàn giao từ máy chủ">
        <div className={styles.dossierHeader}>
          <h2 className={styles.sectionHeading}>Điều kiện bàn giao</h2>
          <Button tone="secondary" size="compact" autoWidth disabled={programContext.loading} onClick={programContext.retry}>
            Kiểm tra lại
          </Button>
        </div>

        {programContext.loading && !programContext.data && (
          <Loading label="Đang kiểm tra điều kiện bàn giao từ máy chủ…" />
        )}

        {programContext.error && (
          <Notice tone="error" title="Chưa xác minh được điều kiện từ máy chủ">
            <p>{programContext.error.message}</p>
            <Button tone="secondary" size="compact" autoWidth onClick={programContext.retry}>
              Thử lại
            </Button>
          </Notice>
        )}

        {contextVerified && completionIssues.length === 0 && (
          <p className={styles.mutedNote}>
            <Badge label="Đủ điều kiện bàn giao" tone="success" /> Không có điều kiện chặn từ máy chủ ở thời điểm kiểm tra.
          </p>
        )}

        {programContext.data && completionIssues.length > 0 && (
          <Notice tone="error" title={`Còn ${completionIssues.length} điều kiện bắt buộc trước khi hoàn tất`}>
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
          <Notice tone="info" title="Lưu ý về phiên bản giá">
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
      </section>

      {task.canRespond && (
        <section className={styles.dossierBox} aria-label="Gửi kết quả bàn giao">
          <h2 className={styles.dossierTitle}>Gửi kết quả bàn giao</h2>
          <Field htmlFor={fieldId} label="Tóm tắt kết quả bàn giao *">
            <textarea
              id={fieldId}
              rows={4}
              maxLength={2000}
              required
              disabled={busy}
              placeholder="VD: Đã hoàn tất gói thực tế, phiên bản giá, lịch chương trình và đề nghị bố trí dịch vụ."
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
                        Mở Gói và giá →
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
              disabled={!canCompleteNow}
              onClick={() => void submitAction('COMPLETE')}
            >
              Hoàn tất
            </Button>
            <Button
              tone="secondary"
              autoWidth
              disabled={!canReturnNow}
              onClick={() => void submitAction('RETURN')}
            >
              Trả lại yêu cầu
            </Button>
          </div>
        </section>
      )}
    </div>
  )
}
