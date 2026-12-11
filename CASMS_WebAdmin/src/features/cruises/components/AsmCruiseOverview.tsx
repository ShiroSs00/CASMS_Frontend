import { useCallback, useRef, useState } from 'react'
import { ApiError, useReadQuery } from '@/shared/api'
import { useSessionAccess } from '@/shared/auth'
import { cabinTypeLabel } from '@/shared/i18n/business-copy'
import { Badge, Button, Loading, Notice } from '@/shared/ui'
import { formatOperatingBudget } from '../api/preparation-api'
import { packageIntents } from '../api/plan-packages'
import { readAsmHandoff, respondAsmHandoff, type AsmHandoffIntent } from '../api/asm-v3-api'
import { mutationOutcomeUnknown } from '@/shared/lib/mutation-outcome'
import type { CruiseDetailView } from '../model/cruise-view'
import type { CruiseWorkTask } from './CruiseWorkHandoff'
import styles from './AsmCruiseWorkspace.module.css'

export type AsmWorkspaceTab = 'overview' | 'packages' | 'program' | 'locations' | 'handoff'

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

function staffInitials(name: string): string {
  const parts = name.replace(/[_.-]+/g, ' ').trim().split(/\s+/).filter(Boolean)
  if (parts.length >= 2) return `${parts[0][0]}${parts[1][0]}`.toUpperCase()
  return name.slice(0, 2).toUpperCase()
}

export function AsmCruiseOverview({
  detail,
  task,
  taskLoading,
  taskError,
  onRetryTask,
  onChanged,
}: {
  detail: CruiseDetailView
  task: CruiseWorkTask | null
  taskLoading: boolean
  taskError: Error | null
  onRetryTask: () => void
  onChanged: () => void
}) {
  const access = useSessionAccess()
  const cruise = detail.cruise
  const [acceptBusy, setAcceptBusy] = useState(false)
  const [acceptError, setAcceptError] = useState('')
  const acceptLock = useRef(false)

  const canReadIntents = access.has('TOUR_PACKAGE_MANAGE') || access.has('CRUISE_READ')
  const intentsQuery = useReadQuery(
    `asm-package-intents:${access.userId}:${cruise.cruiseId}:${task?.revision ?? 0}`,
    useCallback(
      signal => (canReadIntents ? packageIntents(cruise.cruiseId, signal) : Promise.resolve(null)),
      [canReadIntents, cruise.cruiseId],
    ),
  )

  const sessionActorId = access.userId?.trim() ?? ''

  async function acceptTask() {
    if (!task || !task.canAccept || task.status !== 'PENDING' || !sessionActorId || taskLoading || taskError || acceptLock.current) return
    acceptLock.current = true
    setAcceptBusy(true)
    setAcceptError('')
    const intent: AsmHandoffIntent = {
      cruiseId: cruise.cruiseId,
      action: 'ACCEPT',
      revision: task.revision,
      response: '',
      actorId: sessionActorId,
    }
    try {
      await respondAsmHandoff(intent)
      onChanged()
    } catch (cause) {
      if (mutationOutcomeUnknown(cause)) {
        const outcome = await readAsmHandoff(intent).catch(() => null)
        if (outcome === 'confirmed') {
          onChanged()
          return
        }
        setAcceptError('Chưa xác nhận được trạng thái tiếp nhận trên máy chủ. Đang tải lại yêu cầu mới nhất để đối chiếu.')
        onChanged()
      } else if (cause instanceof ApiError && cause.code === 'HANDOFF_CHANGED') {
        setAcceptError('Trạng thái bàn giao vừa thay đổi trên máy chủ. Đang tải lại yêu cầu mới nhất.')
        onChanged()
      } else if (cause instanceof ApiError && cause.status === 401) {
        setAcceptError('Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.')
      } else if (cause instanceof ApiError && cause.status === 403) {
        setAcceptError('Tài khoản hiện không có quyền tiếp nhận yêu cầu chuẩn bị này.')
      } else {
        setAcceptError(cause instanceof Error ? cause.message : 'Chưa tiếp nhận được yêu cầu chuẩn bị.')
      }
    } finally {
      acceptLock.current = false
      setAcceptBusy(false)
    }
  }

  const shipCapacity = task?.shipCapacity ?? detail.ship?.totalCapacity ?? detail.capacity.shipTotalCapacity
  const expectedGuests = task?.expectedPassengerCount ?? cruise.expectedPassengerCount
  const budgetVnd = task?.operatingBudgetVnd ?? null
  const itineraryDays = detail.itinerary?.schedule ?? []
  const itineraryError = detail.supplementaryErrors?.itinerary

  const capacitySummary = [
    expectedGuests != null ? `Dự kiến ${expectedGuests} khách` : null,
    shipCapacity != null ? `Sức chứa tàu ${shipCapacity} khách` : null,
  ].filter(Boolean).join(' · ') || 'Chưa cập nhật quy mô khách'

  return (
    <div className={styles.tabPanel}>
      {taskError && (
        <Notice tone="warning" title="Chưa tải được trạng thái bàn giao">
          <p>{taskError.message}</p>
          <Button tone="secondary" size="compact" autoWidth onClick={onRetryTask}>
            Tải lại yêu cầu
          </Button>
        </Notice>
      )}

      {task && task.status === 'RETURNED' && task.response && (
        <Notice tone="warning" title="Yêu cầu bổ sung từ Quản lý lịch trình">
          <p>{task.response}</p>
        </Notice>
      )}

      <div className={styles.factsStrip} aria-label="Quy mô khách và ngân sách vận hành">
        <div className={styles.factGroup}>
          <span className={styles.summaryLabel}>Khách dự kiến và sức chứa</span>
          <span className={styles.summaryValue}>{capacitySummary}</span>
        </div>
        <div className={styles.factGroup}>
          <span className={styles.summaryLabel}>Ngân sách vận hành</span>
          <span className={styles.summaryValue}>
            {budgetVnd ? formatOperatingBudget(budgetVnd) : 'Chưa thiết lập'}
          </span>
        </div>
      </div>

      {taskLoading && !task && <Loading label="Đang kiểm tra yêu cầu bàn giao…" />}

      {task && (
        <div className={styles.dossierBox}>
          <div className={styles.dossierHeader}>
            <h2 className={styles.dossierTitle}>Yêu cầu chuẩn bị</h2>
            <div className={styles.actionsRow}>
              {task.assignee ? (
                <span className={styles.avatarRow}>
                  <span className={styles.avatarBadge} aria-hidden="true">{staffInitials(task.assignee)}</span>
                  <span>{task.assignee}</span>
                </span>
              ) : (task.status === 'IN_PROGRESS' || task.status === 'COMPLETED' || Boolean(task.assigneeId)) ? (
                <span className={styles.readOnlyTag}>Đã tiếp nhận</span>
              ) : null}
              <Badge label={taskStatusLabels[task.status]} tone={taskStatusTones[task.status]} />
            </div>
          </div>

          <p className={styles.briefText}>{task.request}</p>

          {acceptError && (
            <Notice tone="error" title="Chưa thể tiếp nhận yêu cầu">
              <p>{acceptError}</p>
            </Notice>
          )}

          {task.canAccept && task.status === 'PENDING' && !taskLoading && !taskError && (
            <div className={styles.actionsRow}>
              <Button busy={acceptBusy} disabled={!sessionActorId} autoWidth onClick={() => void acceptTask()}>
                Tiếp nhận yêu cầu
              </Button>
            </div>
          )}
        </div>
      )}

      {task && task.status === 'COMPLETED' && task.response && (
        <div className={styles.dossierBox}>
          <div className={styles.dossierHeader}>
            <h2 className={styles.dossierTitle}>Kết quả bàn giao</h2>
            <Badge label="Đã hoàn tất" tone="success" />
          </div>
          <p className={styles.briefText}>{task.response}</p>
        </div>
      )}

      <div className={styles.twoCol}>
        <section className={styles.sectionBlock} aria-label="Gói dự kiến">
          <h2 className={styles.sectionHeading}>Gói dự kiến</h2>
          {intentsQuery.loading && !intentsQuery.data && <Loading label="Đang tải gói dự kiến…" />}
          {intentsQuery.error && (
            <Notice tone="error" title="Chưa tải được gói dự kiến">
              <p>{intentsQuery.error.message}</p>
              <Button tone="secondary" size="compact" autoWidth onClick={intentsQuery.retry}>
                Thử lại
              </Button>
            </Notice>
          )}
          {intentsQuery.data && intentsQuery.data.intents.length === 0 && (
            <p className={styles.mutedNote}>Chuyến chưa gắn gói dự kiến từ Quản lý lịch trình.</p>
          )}
          {intentsQuery.data && intentsQuery.data.intents.length > 0 && (
            <ul className={styles.intentList}>
              {intentsQuery.data.intents.map(intent => (
                <li key={intent.templateVersionId} className={styles.intentItem}>
                  <div className={styles.intentMeta}>
                    <span className={styles.intentTitle}>{intent.name}</span>
                    <span className={styles.intentSub}>
                      {intent.cabinTypes.length > 0
                        ? intent.cabinTypes.map(cabinTypeLabel).join(', ')
                        : 'Chưa khai báo hạng cabin'}
                    </span>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className={styles.sectionBlock} aria-label="Lịch trình">
          <h2 className={styles.sectionHeading}>Lịch trình</h2>
          {detail.supplementaryLoading && !detail.itinerary && <Loading label="Đang tải lịch trình…" />}
          {itineraryError && (
            <Notice tone="error" title="Chưa tải được lịch trình">
              <p>{itineraryError}</p>
            </Notice>
          )}
          {!detail.supplementaryLoading && !itineraryError && !detail.itinerary && (
            <p className={styles.mutedNote}>Chuyến chưa có lịch trình công bố.</p>
          )}
          {detail.itinerary && itineraryDays.length === 0 && (
            <p className={styles.mutedNote}>{detail.itinerary.routeLabel || detail.itinerary.itineraryName}</p>
          )}
          {itineraryDays.length > 0 && (
            <ol className={styles.itineraryList}>
              {itineraryDays.map(day => (
                <li key={day.day} className={styles.itineraryDay}>
                  <span className={styles.dayBadge}>Ngày {day.day}</span>
                  <span>
                    <strong>{day.label}</strong>
                    {day.planned ? ` · ${day.planned}` : ''}
                  </span>
                </li>
              ))}
            </ol>
          )}
        </section>
      </div>
    </div>
  )
}
