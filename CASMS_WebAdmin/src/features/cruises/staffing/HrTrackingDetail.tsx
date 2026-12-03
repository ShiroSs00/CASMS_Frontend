import { useMemo, useState } from 'react'
import { Badge, Button, DataTable, Empty, Loading, Notice, Tabs } from '@/shared/ui'
import { displayEmployeeName, summarizeOperationalLeadership } from './employee-identity'
import {
  analyzeHrDetailReadiness,
  describeTrackingRow,
  formatHrDate,
  formatHrDateTime,
  formatHrTime24,
} from './hr-staffing-model'
import { HrShipReference } from './HrShipReference'
import { positionLabels, staffingError, type ReviewDetails, type WorkPlan } from './staffing-api'
import styles from './HrStaffingDetail.module.css'

type TrackingTabKey = 'results' | 'windows' | 'activities' | 'ship'

function formatActivityKind(kind: string) {
  if (kind === 'SHORE') return 'Tour trên bờ'
  if (kind === 'ONBOARD') return 'Hoạt động trên tàu'
  return kind
}

export function HrTrackingDetail({
  details,
  workPlan,
  workPlanLoading,
  workPlanError,
  onRetryWorkPlan,
  onBack,
}: {
  details: ReviewDetails
  workPlan: WorkPlan | null | undefined
  workPlanLoading: boolean
  workPlanError: unknown
  onRetryWorkPlan: () => void
  onBack?: () => void
}) {
  const [activeTab, setActiveTab] = useState<TrackingTabKey>('results')

  const current = details.request
  const readiness = useMemo(() => analyzeHrDetailReadiness(details), [details])
  const tracking = useMemo(() => describeTrackingRow(current), [current])
  const leadership = useMemo(() => summarizeOperationalLeadership(details.staff), [details.staff])
  const shipManagers = useMemo(
    () => details.staff.filter(member => member.role === 'SHIP_MANAGER'),
    [details.staff],
  )

  const serviceNeeds = current.serviceNeeds ?? []
  const areaNeeds = current.needs ?? []
  const serviceWindows = useMemo(
    () => (workPlan?.windows ?? []).filter(w => w.kind === 'SERVICE'),
    [workPlan],
  )

  const windowsByDay = useMemo(() => {
    const sorted = [...serviceWindows].sort(
      (a, b) => (Date.parse(a.startsAt) || 0) - (Date.parse(b.startsAt) || 0),
    )
    const map = new Map<string, typeof serviceWindows>()
    for (const win of sorted) {
      const day = formatHrDate(win.startsAt) || 'Chưa xác định ngày'
      const list = map.get(day) ?? []
      list.push(win)
      map.set(day, list)
    }
    return [...map.entries()]
  }, [serviceWindows])

  const staffName = (userId: string) => {
    const member = details.staff.find(staff => staff.userId === userId)
    return member ? displayEmployeeName(member) : 'Chưa cập nhật hồ sơ nhân viên'
  }

  const allReviewIssues = useMemo(() => {
    const list: string[] = []
    if (readiness.progress.shipPlanStale) list.push('Phương án tàu đã thay đổi')
    if (!readiness.hasOperationsManager) list.push('Thiếu Quản lý vận hành cho chuyến')
    if (readiness.progress.totalSlotsGap > 0) {
      list.push(`Thiếu ${readiness.progress.totalSlotsGap} lượt phân công nhân viên phục vụ`)
    }
    if (readiness.progress.uncoveredWindowCount > 0) {
      list.push(`Thiếu ${readiness.progress.uncoveredWindowCount} khung giờ vận hành`)
    }
    if (readiness.missingActivitiesCount > 0) {
      list.push(`Thiếu ${readiness.missingActivitiesCount} ca hoạt động / tour bờ`)
    }
    return list
  }, [readiness])

  const hasIssues = allReviewIssues.length > 0
  const depLabel = formatHrDateTime(current.departure)
  const retLabel = formatHrDateTime(current.returning)
  const effectiveStepLabel =
    current.status === 'OPS_APPROVED'
      ? hasIssues
        ? 'Cần rà soát lại'
        : 'Đã hoàn tất'
      : tracking.currentStepLabel

  const tabItems = [
    { key: 'results' as const, label: 'Kết quả phân công' },
    {
      key: 'windows' as const,
      label: serviceWindows.length > 0 ? `Khung giờ (${serviceWindows.length})` : 'Khung giờ',
    },
    {
      key: 'activities' as const,
      label: details.activities.length > 0 ? `Hoạt động (${details.activities.length})` : 'Hoạt động',
    },
    { key: 'ship' as const, label: 'Thông tin tàu' },
  ]

  return (
    <div className={styles.detailWorkspace}>
      {/* 1. Header */}
      <header className={styles.header}>
        <div className={styles.headerCopy}>
          <div className={styles.headerTitleRow}>
            <h1 className={styles.headerTitle}>{current.cruiseName}</h1>
            <Badge label="Chỉ đọc" tone="neutral" />
          </div>
          <div className={styles.headerMeta}>
            <span className={styles.headerMetaItem}>{current.cruiseCode}</span>
            {details.ship?.name && (
              <>
                <span className={styles.headerMetaSep} aria-hidden="true">·</span>
                <span className={styles.headerMetaItem}>Tàu {details.ship.name}</span>
              </>
            )}
            {(depLabel || retLabel) && (
              <>
                <span className={styles.headerMetaSep} aria-hidden="true">·</span>
                <span className={styles.headerMetaItem}>
                  {depLabel || '—'} – {retLabel || '—'}
                </span>
              </>
            )}
          </div>
        </div>
        {onBack && (
          <Button tone="secondary" size="compact" autoWidth onClick={onBack}>
            Quay lại danh sách
          </Button>
        )}
      </header>

      {/* 2. Tracking Status Strip (3 distinct columns) */}
      <section className={styles.trackingStatusStrip} aria-label="Tình trạng hồ sơ theo dõi">
        <div className={styles.progressCell}>
          <span className={styles.progressLabel}>Trạng thái hồ sơ</span>
          <div className={styles.progressValueRow}>
            <Badge
              label={tracking.recordStatusLabel}
              tone={current.status === 'OPS_APPROVED' ? (hasIssues ? 'warning' : 'success') : tracking.recordStatusTone}
            />
          </div>
          <span className={styles.progressSub}>Trạng thái phê duyệt ghi nhận trên hệ thống</span>
        </div>

        <div className={styles.progressCell}>
          <span className={styles.progressLabel}>Tình trạng đáp ứng hiện tại</span>
          <div className={styles.progressValueRow}>
            <Badge
              label={hasIssues ? 'Cần rà soát' : 'Đáp ứng theo dữ liệu hiện có'}
              tone={hasIssues ? 'warning' : 'success'}
            />
          </div>
          <span className={styles.progressSub}>
            {hasIssues ? allReviewIssues[0] : 'Chưa ghi nhận thiếu hụt hoặc thay đổi cấu hình'}
          </span>
        </div>

        <div className={styles.progressCell}>
          <span className={styles.progressLabel}>Bước xử lý</span>
          <div className={styles.progressValueRow}>
            <span className={styles.progressValue}>{effectiveStepLabel}</span>
          </div>
          <span className={styles.progressSub}>Hồ sơ đang ở chế độ theo dõi chỉ đọc</span>
        </div>
      </section>

      {/* 3. Consolidated Review Guidance when issues exist */}
      {hasIssues && (
        <Notice
          tone="warning"
          title={
            current.status === 'OPS_APPROVED'
              ? 'Hồ sơ đã duyệt nhưng cần rà soát lại'
              : 'Phương án đang có điểm cần rà soát'
          }
        >
          <ul style={{ margin: '4px 0 6px', paddingLeft: '18px' }}>
            {allReviewIssues.map(issue => (
              <li key={issue}>{issue}</li>
            ))}
          </ul>
          <p style={{ margin: 0 }}>
            Hồ sơ này đang ở chế độ chỉ đọc đối với Quản lý nhân sự. Khi cần cập nhật lại cấu hình tàu hoặc điều chỉnh phân công, Quản lý lịch trình hoặc Quản lý vận hành sẽ thực hiện chuyển lại bước xử lý theo quy trình.
          </p>
        </Notice>
      )}

      {/* 4. Read-Only Result Tabs */}
      <Tabs
        id="hr-tracking-detail-tabs"
        label="Nội dung theo dõi phương án"
        value={activeTab}
        items={tabItems}
        onChange={setActiveTab}
      />

      <div
        id={`hr-tracking-detail-tabs-panel-${activeTab}`}
        role="tabpanel"
        aria-labelledby={`hr-tracking-detail-tabs-tab-${activeTab}`}
        tabIndex={0}
      >
        {activeTab === 'results' && (
          <div className={styles.tabPanel}>
            <section className={styles.sectionBlock} aria-labelledby="hr-track-leadership-heading">
              <div className={styles.sectionHeader}>
                <h2 id="hr-track-leadership-heading" className={styles.sectionTitle}>Nhân sự quản lý</h2>
              </div>
              <DataTable
                label="Kết quả phân công nhân sự quản lý"
                headers={['Vị trí', 'Người phụ trách', 'Tình trạng']}
              >
                <tr>
                  <th scope="row">Quản lý tàu</th>
                  <td>
                    {shipManagers.length > 0
                      ? shipManagers.map(m => displayEmployeeName(m)).join(', ')
                      : <span className={styles.cellSecondary}>Chưa phân công</span>}
                  </td>
                  <td>
                    <Badge
                      label={shipManagers.length > 0 ? 'Đã phân công' : 'Chưa phân công'}
                      tone={shipManagers.length > 0 ? 'success' : 'neutral'}
                    />
                  </td>
                </tr>
                <tr>
                  <th scope="row">Quản lý vận hành</th>
                  <td>
                    {leadership.hasOperationsManager
                      ? leadership.operationsManagers.map(m => displayEmployeeName(m)).join(', ')
                      : <span className={styles.cellSecondary}>Chưa phân công</span>}
                  </td>
                  <td>
                    <Badge
                      label={leadership.hasOperationsManager ? 'Đã phân công' : 'Còn thiếu'}
                      tone={leadership.hasOperationsManager ? 'success' : 'warning'}
                    />
                  </td>
                </tr>
                {leadership.hasCaptain && (
                  <tr>
                    <th scope="row">Thuyền trưởng</th>
                    <td>{leadership.captains.map(m => displayEmployeeName(m)).join(', ')}</td>
                    <td>
                      <Badge label="Vai trò tách biệt" tone="info" />
                    </td>
                  </tr>
                )}
              </DataTable>
            </section>

            <section className={styles.sectionBlock} aria-labelledby="hr-track-serving-heading">
              <div className={styles.sectionHeader}>
                <h2 id="hr-track-serving-heading" className={styles.sectionTitle}>Nhân sự dịch vụ và khu vực</h2>
                <span className={styles.sectionMeta}>
                  {readiness.progress.noServiceOrAreaDemand
                    ? 'Không có nhu cầu'
                    : `${readiness.progress.totalSlotsAssigned}/${readiness.progress.totalSlotsRequired} lượt phân công`}
                </span>
              </div>

              {readiness.unknownServiceDemand ? (
                <Notice tone="warning" title="Chưa xác định đầy đủ nhu cầu dịch vụ">
                  Dữ liệu định biên của một số dịch vụ chưa đầy đủ.
                </Notice>
              ) : serviceNeeds.length === 0 && areaNeeds.length === 0 ? (
                <Empty title="Không có nhu cầu nhân viên dịch vụ hoặc khu vực">
                  <p>Không có nhu cầu dịch vụ không đồng nghĩa toàn bộ phương án đã đủ điều kiện nếu còn thiếu nhân sự quản lý hoặc phương án tàu đã thay đổi.</p>
                </Empty>
              ) : (
                <DataTable
                  label="Kết quả phân công nhân viên dịch vụ và khu vực"
                  headers={['Dịch vụ / Vị trí', 'Khu vực', 'Nhu cầu', 'Nhân viên đã phân công', 'Hiệu lực']}
                >
                  {serviceNeeds.map(item => {
                    const gap = Math.max(0, item.requiredCount - item.assignedUserIds.length)
                    return (
                      <tr key={`svc:${item.serviceId}`}>
                        <th scope="row">
                          <span className={styles.cellPrimary}>{item.serviceName}</span>
                          {item.terminalName && <span className={styles.cellSecondary}>{item.terminalName}</span>}
                        </th>
                        <td>{item.areaName}</td>
                        <td style={{ fontVariantNumeric: 'tabular-nums' }}>
                          {item.assignedUserIds.length}/{item.requiredCount} lượt
                        </td>
                        <td>
                          {item.assignedUserIds.length === 0 ? (
                            <span className={styles.cellSecondary}>Chưa phân công</span>
                          ) : (
                            <div className={styles.staffChips}>
                              {item.assignedUserIds.map(uid => (
                                <span
                                  key={uid}
                                  className={`${styles.staffChip} ${readiness.progress.shipPlanStale ? styles.staffChipStale : ''}`}
                                >
                                  {staffName(uid)}
                                </span>
                              ))}
                            </div>
                          )}
                        </td>
                        <td>
                          {readiness.progress.shipPlanStale ? (
                            <Badge label="Cần đối chiếu lại" tone="warning" />
                          ) : gap > 0 ? (
                            <Badge label={`Thiếu ${gap} lượt`} tone="warning" />
                          ) : (
                            <Badge label="Đáp ứng" tone="success" />
                          )}
                        </td>
                      </tr>
                    )
                  })}
                  {areaNeeds.map(need => {
                    const gap = Math.max(0, need.requiredCount - need.assignedUserIds.length)
                    return (
                      <tr key={`area:${need.needId}`}>
                        <th scope="row">
                          <span className={styles.cellPrimary}>
                            {positionLabels[need.positionCode] ?? need.positionCode}
                          </span>
                          <span className={styles.cellSecondary}>Vị trí bổ sung tại khu vực</span>
                        </th>
                        <td>{need.areaName}</td>
                        <td style={{ fontVariantNumeric: 'tabular-nums' }}>
                          {need.assignedUserIds.length}/{need.requiredCount} lượt
                        </td>
                        <td>
                          {need.assignedUserIds.length === 0 ? (
                            <span className={styles.cellSecondary}>Chưa phân công</span>
                          ) : (
                            <div className={styles.staffChips}>
                              {need.assignedUserIds.map(uid => (
                                <span
                                  key={uid}
                                  className={`${styles.staffChip} ${readiness.progress.shipPlanStale ? styles.staffChipStale : ''}`}
                                >
                                  {staffName(uid)}
                                </span>
                              ))}
                            </div>
                          )}
                        </td>
                        <td>
                          {readiness.progress.shipPlanStale ? (
                            <Badge label="Cần đối chiếu lại" tone="warning" />
                          ) : gap > 0 ? (
                            <Badge label={`Thiếu ${gap} lượt`} tone="warning" />
                          ) : (
                            <Badge label="Đáp ứng" tone="success" />
                          )}
                        </td>
                      </tr>
                    )
                  })}
                </DataTable>
              )}
            </section>
          </div>
        )}

        {activeTab === 'windows' && (
          <div className={styles.tabPanel}>
            <section className={styles.sectionBlock} aria-labelledby="hr-track-windows-heading">
              <div className={styles.sectionHeader}>
                <h2 id="hr-track-windows-heading" className={styles.sectionTitle}>Khung giờ vận hành</h2>
              </div>
              {workPlanLoading ? (
                <Loading label="Đang tải khung giờ vận hành…" />
              ) : workPlanError ? (
                <Notice tone="error" title="Chưa tải được khung giờ vận hành">
                  <p>{staffingError(workPlanError)}</p>
                  <Button tone="secondary" size="compact" autoWidth onClick={onRetryWorkPlan}>
                    Thử lại
                  </Button>
                </Notice>
              ) : windowsByDay.length === 0 ? (
                <Empty title="Không có khung giờ vận hành dịch vụ" />
              ) : (
                windowsByDay.map(([dayLabel, windowsInDay]) => (
                  <div key={dayLabel} className={styles.dayGroup}>
                    <div className={styles.dayHeading}>
                      <h4>Ngày {dayLabel}</h4>
                      <span className={styles.sectionMeta}>{windowsInDay.length} khung giờ</span>
                    </div>
                    <DataTable
                      label={`Khung giờ ngày ${dayLabel}`}
                      headers={['Dịch vụ', 'Giờ vận hành (24h)', 'Nhu cầu', 'Nhân viên đã phân công']}
                    >
                      {windowsInDay.map(win => {
                        const reqCount = win.requiredStaffCount ?? 1
                        const assignedIds = win.userIds ?? []
                        const covered = assignedIds.length >= reqCount
                        const startT = formatHrTime24(win.startsAt)
                        const endT = formatHrTime24(win.endsAt)
                        return (
                          <tr key={win.windowId}>
                            <th scope="row">{win.name}</th>
                            <td style={{ fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' }}>
                              {startT && endT ? `${startT} – ${endT}` : '—'}
                            </td>
                            <td>
                              <Badge
                                label={`${assignedIds.length}/${reqCount} người`}
                                tone={covered ? 'success' : 'warning'}
                              />
                            </td>
                            <td>
                              {assignedIds.length === 0
                                ? <span className={styles.cellSecondary}>Chưa phân công</span>
                                : assignedIds.map(uid => win.staff?.find(s => s.userId === uid)?.fullName || staffName(uid)).join(', ')}
                            </td>
                          </tr>
                        )
                      })}
                    </DataTable>
                  </div>
                ))
              )}
            </section>
          </div>
        )}

        {activeTab === 'activities' && (
          <div className={styles.tabPanel}>
            <section className={styles.sectionBlock} aria-labelledby="hr-track-activities-heading">
              <div className={styles.sectionHeader}>
                <h2 id="hr-track-activities-heading" className={styles.sectionTitle}>Hoạt động và tour bờ</h2>
              </div>
              {details.activities.length === 0 ? (
                <Empty title="Không có hoạt động hoặc tour bờ" />
              ) : (
                <DataTable
                  label="Kết quả phân công hoạt động và tour bờ"
                  headers={['Hoạt động / Tour bờ', 'Loại', 'Nhu cầu', 'Người phụ trách', 'Tình trạng']}
                >
                  {details.activities.map(activity => {
                    const req = activity.requiredStaffCount
                    const known = typeof req === 'number' && Number.isInteger(req) && req > 0
                    const covered = known && activity.staffIds.length >= req
                    return (
                      <tr key={activity.activityId}>
                        <th scope="row">{activity.name}</th>
                        <td>{formatActivityKind(activity.kind)}</td>
                        <td style={{ fontVariantNumeric: 'tabular-nums' }}>
                          {known ? `${activity.staffIds.length}/${req} người` : 'Chưa xác định'}
                        </td>
                        <td>
                          {activity.staffIds.length > 0
                            ? activity.staffIds.map(staffName).join(', ')
                            : <span className={styles.cellSecondary}>Chưa phân công</span>}
                        </td>
                        <td>
                          <Badge
                            label={!known ? 'Chưa xác định' : covered ? 'Đủ người' : 'Còn thiếu'}
                            tone={!known ? 'neutral' : covered ? 'success' : 'warning'}
                          />
                        </td>
                      </tr>
                    )
                  })}
                </DataTable>
              )}
            </section>
          </div>
        )}

        {activeTab === 'ship' && <HrShipReference details={details} />}
      </div>
    </div>
  )
}
