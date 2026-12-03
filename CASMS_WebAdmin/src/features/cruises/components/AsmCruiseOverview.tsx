import { useCallback, useRef, useState } from 'react'
import { ApiError, apiRequest, useReadQuery } from '@/shared/api'
import { useSessionAccess } from '@/shared/auth'
import { cabinTypeLabel } from '@/shared/i18n/business-copy'
import { journeyTime } from '@/shared/lib/journey-time'
import { Badge, Button, Empty, Loading, Notice, Panel } from '@/shared/ui'
import { formatOperatingBudget } from '../api/preparation-api'
import { packageIntents } from '../api/plan-packages'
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
  onNavigateTab,
  onChanged,
}: {
  detail: CruiseDetailView
  task: CruiseWorkTask | null
  taskLoading: boolean
  taskError: Error | null
  onRetryTask: () => void
  onNavigateTab: (tab: AsmWorkspaceTab) => void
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

  async function acceptTask() {
    if (!task || !task.canAccept || acceptLock.current) return
    acceptLock.current = true
    setAcceptBusy(true)
    setAcceptError('')
    try {
      await apiRequest(`/cruise-work/${encodeURIComponent(cruise.cruiseId)}/ASM`, {
        method: 'PUT',
        body: { action: 'ACCEPT', revision: task.revision, response: '' },
      })
      onChanged()
    } catch (cause) {
      if (cause instanceof ApiError && cause.code === 'HANDOFF_CHANGED') {
        setAcceptError('Trạng thái bàn giao vừa thay đổi trên máy chủ. Đang tải lại yêu cầu mới nhất.')
        onChanged()
      } else {
        setAcceptError(cause instanceof Error ? cause.message : 'Chưa tiếp nhận được yêu cầu chuẩn bị.')
      }
    } finally {
      acceptLock.current = false
      setAcceptBusy(false)
    }
  }

  const shipName = task?.shipName ?? detail.ship?.shipName ?? 'Chưa phân công tàu'
  const shipCapacity = task?.shipCapacity ?? detail.ship?.totalCapacity ?? detail.capacity.shipTotalCapacity
  const expectedGuests = task?.expectedPassengerCount ?? cruise.expectedPassengerCount
  const budgetVnd = task?.operatingBudgetVnd ?? null
  const scheduleRange = `${journeyTime(task?.departureAt ?? cruise.departureDatetime)} → ${journeyTime(task?.returnAt ?? cruise.returnDatetime)}`
  const itineraryDays = detail.itinerary?.schedule ?? []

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
        <Notice tone="warning" title="Nội dung cần bổ sung theo phản hồi">
          <p>{task.response}</p>
        </Notice>
      )}

      {task && (task.staffingStatus === 'PENDING_ASM' || task.staffingStatus === 'PENDING_SHIP_REVIEW') && task.shipAssigned === false && (
        <Notice tone="info" title="Chuyến chưa phân công Quản lý tàu">
          <p>Bạn vẫn có thể chuẩn bị gói, chương trình và đề nghị bố trí dịch vụ; kết quả sẽ chuyển tiếp khi Quản lý tàu được phân công.</p>
        </Notice>
      )}

      <div className={styles.summaryGrid} aria-label="Thông số chuyến khởi hành">
        <div className={styles.summaryCard}>
          <span className={styles.summaryLabel}>Tàu và sức chứa</span>
          <span className={styles.summaryValue}>
            {shipName}
            {shipCapacity != null ? ` · ${shipCapacity} khách` : ''}
          </span>
        </div>
        <div className={styles.summaryCard}>
          <span className={styles.summaryLabel}>Quy mô khách dự kiến</span>
          <span className={styles.summaryValue}>
            {expectedGuests != null ? `${expectedGuests} hành khách` : 'Chưa cập nhật'}
          </span>
        </div>
        <div className={styles.summaryCard}>
          <span className={styles.summaryLabel}>Ngân sách vận hành</span>
          <span className={styles.summaryValue}>
            {budgetVnd ? formatOperatingBudget(budgetVnd) : 'Chưa thiết lập'}
          </span>
        </div>
        <div className={styles.summaryCard}>
          <span className={styles.summaryLabel}>Thời gian hành trình</span>
          <span className={styles.summaryValue}>{scheduleRange}</span>
        </div>
      </div>

      {taskLoading && !task && <Loading label="Đang kiểm tra yêu cầu bàn giao…" />}

      {task && (
        <Panel title="Yêu cầu chuẩn bị từ Quản lý lịch trình">
          <div className={styles.actionsRow}>
            <Badge label={taskStatusLabels[task.status]} tone={taskStatusTones[task.status]} />
            {task.assignee && (
              <span className={styles.avatarRow}>
                <span className={styles.avatarBadge} aria-hidden="true">{staffInitials(task.assignee)}</span>
                <span>Phụ trách: <strong>{task.assignee}</strong></span>
              </span>
            )}
          </div>

          <div className={styles.briefBox}>
            <span className={styles.briefLabel}>Nội dung yêu cầu</span>
            <p className={styles.briefText}>{task.request}</p>
          </div>

          {task.status !== 'RETURNED' && task.response && (
            <div className={styles.summaryCard}>
              <span className={styles.summaryLabel}>Kết quả đã bàn giao</span>
              <p className={styles.briefText}>{task.response}</p>
            </div>
          )}

          {acceptError && (
            <Notice tone="error" title="Chưa thể tiếp nhận yêu cầu">
              <p>{acceptError}</p>
            </Notice>
          )}

          <div className={styles.actionsRow}>
            {task.canAccept && (
              <Button busy={acceptBusy} autoWidth onClick={() => void acceptTask()}>
                Tiếp nhận yêu cầu
              </Button>
            )}
            <Button tone={task.canAccept ? 'secondary' : 'primary'} autoWidth onClick={() => onNavigateTab('packages')}>
              Gói và quyền lợi
            </Button>
            <Button tone="secondary" autoWidth onClick={() => onNavigateTab('program')}>
              Chương trình theo ngày
            </Button>
            <Button tone="secondary" autoWidth onClick={() => onNavigateTab('locations')}>
              Bố trí dịch vụ
            </Button>
            {task.canRespond && (
              <Button tone="secondary" autoWidth onClick={() => onNavigateTab('handoff')}>
                Kiểm tra và bàn giao
              </Button>
            )}
          </div>
        </Panel>
      )}

      {!task && !taskLoading && (
        <Panel title="Phạm vi chuẩn bị chuyến">
          <div className={styles.actionsRow}>
            <Button autoWidth onClick={() => onNavigateTab('packages')}>
              Gói và quyền lợi
            </Button>
            <Button tone="secondary" autoWidth onClick={() => onNavigateTab('program')}>
              Chương trình theo ngày
            </Button>
            <Button tone="secondary" autoWidth onClick={() => onNavigateTab('locations')}>
              Bố trí dịch vụ
            </Button>
          </div>
        </Panel>
      )}

      <div className={styles.twoCol}>
        <Panel
          title="Gói dự kiến từ Quản lý lịch trình"
          subtitle="Danh sách gói dự kiến do CRM chọn để tham chiếu khi tạo gói thực tế và đối chiếu quyền lợi. Không thể chỉnh sửa tại đây."
        >
          {intentsQuery.loading && <Loading label="Đang tải gói dự kiến…" />}
          {intentsQuery.error && (
            <Notice tone="error" title="Chưa tải được gói dự kiến">
              <p>{intentsQuery.error.message}</p>
              <Button tone="secondary" size="compact" autoWidth onClick={intentsQuery.retry}>
                Thử lại
              </Button>
            </Notice>
          )}
          {intentsQuery.data && intentsQuery.data.intents.length === 0 && (
            <Empty title="Chưa có gói dự kiến từ Quản lý lịch trình" />
          )}
          {intentsQuery.data && intentsQuery.data.intents.length > 0 && (
            <>
              <ul className={styles.intentList}>
                {intentsQuery.data.intents.map(intent => (
                  <li key={intent.templateVersionId} className={styles.intentItem}>
                    <div>
                      <strong>{intent.name}</strong>
                      <div className={styles.intentMeta}>
                        {intent.cabinTypes.map(cabinTypeLabel).join(', ')}
                      </div>
                    </div>
                    <Badge label="Gói dự kiến (tham chiếu)" tone="info" />
                  </li>
                ))}
              </ul>
              <div>
                <Button tone="secondary" size="compact" autoWidth onClick={() => onNavigateTab('packages')}>
                  Tạo và đối chiếu gói thực tế →
                </Button>
              </div>
            </>
          )}
        </Panel>

        <Panel
          title="Lịch trình dự kiến của chuyến"
          subtitle={detail.itinerary?.routeLabel || `${detail.departurePort.portName || 'Cảng đi'} → ${detail.returnPort.portName || 'Cảng về'}`}
        >
          {itineraryDays.length === 0 ? (
            <Empty title="Chưa có chi tiết lịch trình theo ngày" />
          ) : (
            <ul className={styles.scheduleList}>
              {itineraryDays.map(day => (
                <li key={`${day.day}:${day.label}`} className={styles.scheduleItem}>
                  <span className={styles.dayTag}>Ngày {day.day}</span>
                  <div>
                    <strong>{day.label}</strong>
                    <div className={styles.intentMeta}>{day.planned}</div>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </div>
    </div>
  )
}
