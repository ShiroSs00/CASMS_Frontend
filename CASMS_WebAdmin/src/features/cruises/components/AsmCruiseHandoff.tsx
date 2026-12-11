import { useCallback, useId, useMemo, useRef, useState } from 'react'
import { ApiError, apiRequest, useReadQuery } from '@/shared/api'
import { useSessionAccess } from '@/shared/auth'
import { cruisePackageApi } from '@/domain/cruise-package'
import { Badge, Button, Field, Loading, Notice, useUnsavedFormGuard } from '@/shared/ui'
import { parsePackageBenefitUnboundErrors } from '../model/package-benefit-errors'
import { mutationOutcomeUnknown } from '@/shared/lib/mutation-outcome'
import { decodeCompletionIssues, readAsmHandoff, respondAsmHandoff, type AsmHandoffIntent } from '../api/asm-v3-api'
import { resolveIssueTarget, asmIssueText, type AsmTaskLink } from '../model/asm-v3-program'
import type { CruiseWorkTask } from './CruiseWorkHandoff'
import type { AsmWorkspaceTab } from './AsmCruiseOverview'
import styles from './AsmCruiseWorkspace.module.css'

type ProgramContextData = {
  planStatus: string
  unifiedPackageReview?: boolean
  mayConfigure?: boolean
  completionIssues?: unknown
}

function staffInitials(name: string): string {
  const parts = name.replace(/[_.-]+/g, ' ').trim().split(/\s+/).filter(Boolean)
  if (parts.length >= 2) return `${parts[0][0]}${parts[1][0]}`.toUpperCase()
  return name.slice(0, 2).toUpperCase()
}

export function AsmCruiseHandoff({
  cruiseId,
  task,
  taskFresh,
  active,
  onNavigateTab,
  onChanged,
}: {
  cruiseId: string
  task: CruiseWorkTask
  taskFresh: boolean
  active: boolean
  onNavigateTab: (tab: AsmWorkspaceTab, extra?: AsmTaskLink) => void
  onChanged: () => void
}) {
  const access = useSessionAccess()
  const fieldId = useId()
  const [responseText, setResponseText] = useState('')
  const [busy, setBusy] = useState(false)
  const [mutationError, setMutationError] = useState<Error | null>(null)
  const [pending, setPending] = useState<AsmHandoffIntent | null>(null)
  const lock = useRef(false)
  const workspacePath = `/asm/preparation/${encodeURIComponent(cruiseId)}`
  const guard = useUnsavedFormGuard(Boolean(responseText.trim()), busy || !!pending, (_, next) =>
    busy || !!pending || (next.pathname !== workspacePath && !next.pathname.startsWith(workspacePath + '/')))

  const isCompleted = task.status === 'COMPLETED'
  const readContext = active && !isCompleted

  const programContext = useReadQuery(
    `asm-handoff-context:${access.userId}:${cruiseId}:${task.revision}:${readContext}`,
    useCallback(
      signal => readContext ? apiRequest<ProgramContextData>(`/cruise-work/${encodeURIComponent(cruiseId)}/program-context`, { signal }) : Promise.resolve(null),
      [cruiseId, readContext],
    ),
  )

  const canReadOffers = active && !isCompleted && access.has('TOUR_PACKAGE_MANAGE')
  const offersQuery = useReadQuery(
    `asm-handoff-offers:${access.userId}:${cruiseId}:${task.revision}:${canReadOffers}`,
    useCallback(
      signal => (canReadOffers ? cruisePackageApi.offers(cruiseId, signal) : Promise.resolve([])),
      [canReadOffers, cruiseId],
    ),
  )

  const contextIssues = useMemo(() => decodeCompletionIssues(programContext.data?.completionIssues), [programContext.data?.completionIssues])
  const details = mutationError instanceof ApiError && mutationError.status === 422 ? mutationError.details : null
  const rejectedIssues = details && typeof details === 'object' && 'issues' in details ? decodeCompletionIssues(details.issues) : null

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
          message: `Gói "${item.template.version.name}" (${item.offer.logicalCategory}) chỉ có phiên bản giá cũ. Kiểm tra và tạo phiên bản giá nếu cần.`,
          offerId: item.offer.id,
        })
      }
    }
    return items
  }, [offersQuery.data])

  const parsedErrors = parsePackageBenefitUnboundErrors(mutationError, offersQuery.data)

  // A 422 triggers retry(), so a subsequent non-stale read is newer than that rejection.
  const contextVerified = readContext && !programContext.stale && contextIssues !== null
  const completionIssues = contextVerified ? contextIssues : rejectedIssues ?? contextIssues ?? []

  const sessionActorId = access.userId?.trim() ?? ''
  const taskAssigneeId = typeof task.assigneeId === 'string' ? task.assigneeId.trim() : ''
  const taskInScope = task.cruiseId === cruiseId && task.group === 'ASM'
  const assigneeIdentityVerified = Boolean(sessionActorId) && Boolean(taskAssigneeId) && taskAssigneeId === sessionActorId
  const missingIdentityContract = task.status === 'IN_PROGRESS' && task.canRespond === true && !assigneeIdentityVerified
  const mayRespond = active && taskInScope && taskFresh && Number.isSafeInteger(task.revision) && task.revision >= 0 &&
    task.status === 'IN_PROGRESS' && task.canRespond === true && assigneeIdentityVerified
  const canCompleteNow = Boolean(
    mayRespond && !pending
    && contextVerified
    && completionIssues.length === 0
    && responseText.trim().length > 0
    && !busy,
  )

  const canReturnNow = Boolean(
    mayRespond && !pending
    && responseText.trim().length > 0
    && !busy,
  )

  function finishAction() {
    setPending(null)
    setResponseText('')
    setMutationError(null)
    programContext.retry()
    offersQuery.retry()
    onChanged()
  }

  async function reconcile() {
    if (!pending || lock.current) return
    lock.current = true
    setBusy(true)
    try {
      const outcome = await readAsmHandoff(pending)
      if (outcome === 'confirmed') {
        finishAction()
      } else if (outcome === 'unchanged') {
        setPending(null)
        setMutationError(new Error('Yêu cầu vẫn ở phiên bản trước. Kiểm tra điều kiện và nội dung trước khi gửi lại.'))
        programContext.retry()
        onChanged()
      } else {
        setMutationError(new Error('Chưa xác nhận được yêu cầu đã chuyển trạng thái. Kiểm tra hồ sơ chuyến trước khi tiếp tục.'))
        onChanged()
      }
    } catch {
      setMutationError(new Error('Chưa đọc được trạng thái bàn giao hiện hành.'))
    } finally {
      lock.current = false
      setBusy(false)
    }
  }

  async function submitAction(action: AsmHandoffIntent['action']) {
    if (lock.current || pending || !taskFresh || !active || !sessionActorId || !taskInScope) return
    if (action === 'ACCEPT' && (!task.canAccept || task.status !== 'PENDING')) return
    if (action === 'COMPLETE' && !canCompleteNow) return
    if (action === 'RETURN' && !canReturnNow) return
    lock.current = true
    setBusy(true)
    setMutationError(null)
    const intent: AsmHandoffIntent = {
      cruiseId,
      action,
      revision: task.revision,
      response: action === 'ACCEPT' ? '' : responseText.trim(),
      actorId: sessionActorId,
    }
    try {
      await respondAsmHandoff(intent)
      finishAction()
    } catch (cause) {
      setMutationError(cause instanceof Error ? cause : new Error('Chưa gửi được phản hồi bàn giao.'))
      if (mutationOutcomeUnknown(cause)) setPending(intent)
      if (cause instanceof ApiError && (cause.code === 'HANDOFF_CHANGED' || cause.status === 422)) {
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
            <span className={styles.readOnlyTag}>Đã hoàn tất bàn giao</span>
          </div>

          {taskFresh && task.staffingStatus === 'PENDING_FINANCE' && <p>Đang chờ Tài chính tiếp nhận.</p>}
          {task.assignee ? (
            <div className={styles.avatarRow}>
              <span className={styles.avatarBadge} aria-hidden="true">{staffInitials(task.assignee)}</span>
              <span>Người thực hiện: <strong>{task.assignee}</strong></span>
            </div>
          ) : (
            <p className={styles.mutedNote}>Người thực hiện: <strong>Đã tiếp nhận</strong></p>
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
      {pending && <Notice title="Cần đối chiếu trạng thái bàn giao" tone="warning">
        <p>{mutationError?.message ?? 'Chưa nhận được xác nhận từ máy chủ.'}</p>
        <Button tone="secondary" autoWidth disabled={busy} onClick={() => void reconcile()}>Đối chiếu trạng thái</Button>
      </Notice>}
      {!pending && mutationError && task.status === 'PENDING' && <Notice title="Chưa tiếp nhận được yêu cầu" tone="error">{mutationError.message}</Notice>}
      {task.status === 'RETURNED' && task.response && (
        <Notice tone="warning" title="Yêu cầu bổ sung">
          <p>{task.response}</p>
        </Notice>
      )}

      {task.canAccept && task.status === 'PENDING' && (
        <div className={styles.dossierBox}>
          <div className={styles.dossierHeader}>
            <h2 className={styles.dossierTitle}>Chờ tiếp nhận yêu cầu</h2>
            <Button busy={busy} disabled={!taskFresh || !!pending || !sessionActorId} size="compact" autoWidth onClick={() => void submitAction('ACCEPT')}>
              Tiếp nhận yêu cầu
            </Button>
          </div>
          <p className={styles.mutedNote}>Tiếp nhận yêu cầu chuẩn bị trước khi kiểm tra điều kiện và bàn giao.</p>
        </div>
      )}

      <section className={styles.sectionBlock} aria-label="Điều kiện bàn giao từ máy chủ">
        <div className={styles.dossierHeader}>
          <h2 className={styles.sectionHeading}>Điều kiện bàn giao</h2>
          <Button tone="secondary" size="compact" autoWidth disabled={programContext.loading || programContext.refreshing || busy || !!pending} onClick={programContext.retry}>
            Kiểm tra lại
          </Button>
        </div>

        {(programContext.loading || programContext.refreshing) && (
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

        {programContext.data && contextIssues === null && !programContext.stale && <Notice title="Chưa xác minh được danh sách điều kiện bàn giao" tone="error">Tải lại danh sách trước khi hoàn tất.</Notice>}

        {contextVerified && completionIssues.length === 0 && (
          <p className={styles.mutedNote}>
            <Badge label="Đủ điều kiện bàn giao" tone="success" /> Không có điều kiện chặn từ máy chủ ở thời điểm kiểm tra.
          </p>
        )}

        {completionIssues.length > 0 && (
          <Notice tone={contextVerified ? 'error' : 'warning'} title={contextVerified
            ? `Còn ${completionIssues.length} điều kiện bàn giao`
            : rejectedIssues ? 'Điều kiện từ lần gửi trước' : 'Điều kiện từ lần kiểm tra trước'}>
            <ul className={styles.blockerList}>
              {completionIssues.map((issue, idx) => {
                const target = resolveIssueTarget(issue)
                return (
                  <li key={`${issue.code}:${issue.id}:${idx}`} className={styles.blockerItem}>
                    <div className={styles.blockerText}>
                      <strong>{asmIssueText(issue)}</strong>
                      {target?.extra?.programKind && <p>{target.label.replace('Mở ', 'Loại chương trình · ')}</p>}
                    </div>
                    {target && (
                      <Button
                        tone="secondary"
                        size="compact"
                        autoWidth
                        onClick={() => onNavigateTab(target.tab, target.extra)}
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

        {!offersQuery.stale && offerReminders.length > 0 && (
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
          {missingIdentityContract && (
            <Notice tone="warning" title="Chưa xác minh được định danh người phụ trách">
              <p>Hệ thống chưa đối chiếu được định danh người phụ trách cho yêu cầu này. Hãy tải lại trạng thái hoặc kiểm tra phiên bản đồng bộ của máy chủ trước khi gửi kết quả.</p>
              <Button tone="secondary" size="compact" autoWidth onClick={onChanged}>
                Tải lại trạng thái
              </Button>
            </Notice>
          )}
          <Field htmlFor={fieldId} label="Tóm tắt kết quả bàn giao *">
            <textarea
              id={fieldId}
              rows={4}
              maxLength={2000}
              required
              disabled={busy || !!pending}
              placeholder="VD: Đã hoàn tất gói thực tế, phiên bản giá, lịch chương trình và đề nghị bố trí dịch vụ."
              value={responseText}
              onChange={event => setResponseText(event.target.value)}
            />
          </Field>

          {mutationError && !pending && (
            <Notice tone="error" title="Kết quả lần gửi trước">
              <p>{mutationError.message}</p>
              {contextVerified && !!rejectedIssues?.length && <details>
                <summary>Xem điều kiện từ lần gửi trước</summary>
                <ul>{rejectedIssues.map((issue, index) => <li key={index}>{asmIssueText(issue)}</li>)}</ul>
              </details>}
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
              {!rejectedIssues && parsedErrors.otherIssues.length > 0 && (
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
