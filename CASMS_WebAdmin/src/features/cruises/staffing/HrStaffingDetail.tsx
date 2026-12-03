import { useMemo, useRef, useState, type ReactNode } from 'react'
import { Badge, Button, DataTable, Empty, Field, Loading, Modal, Notice, Tabs } from '@/shared/ui'
import type { CruiseStaffOptions } from '../api/cruise-staff-api'
import { describeReturnImpact } from '../model/preparation-review-model'
import { displayEmployeeName, summarizeOperationalLeadership } from './employee-identity'
import {
  analyzeHrDetailReadiness,
  formatHrDate,
  formatHrDateTime,
  formatHrTime24,
  type HrDetailTabKey,
} from './hr-staffing-model'
import { HrAssignmentModal, type HrCandidateItem } from './HrAssignmentModal'
import { HrShipReference } from './HrShipReference'
import { resetImpactCopy } from './ship-review'
import {
  positionLabels,
  staffingError,
  staffingStatusLabel,
  type ReviewDetails,
  type WorkPlan,
} from './staffing-api'
import styles from './HrStaffingDetail.module.css'

type ActiveModalTarget =
  | { kind: 'ops-manager' }
  | { kind: 'service'; serviceId: string; serviceName: string; areaName: string; missingCount: number; assignedIds: string[] }
  | { kind: 'area'; needId: string; areaName: string; positionCode: string; missingCount: number; assignedIds: string[] }
  | { kind: 'window'; windowId: string; serviceName: string; windowLabel: string; missingCount: number; assignedIds: string[] }

function formatActivityKind(kind: string) {
  if (kind === 'SHORE') return 'Tour trên bờ'
  if (kind === 'ONBOARD') return 'Hoạt động trên tàu'
  return kind
}

export function HrStaffingDetail({
  details,
  workPlan,
  workPlanLoading,
  workPlanError,
  onRetryWorkPlan,
  options,
  optionsLoading,
  optionsError,
  onRetryOptions,
  canAssignNeeds,
  canAssignCruiseStaff,
  disabled,
  busy,
  stale,
  error,
  recoveryNotice,
  activitySection,
  onBack,
  onAssignServiceNeed,
  onAssignAreaNeed,
  onAssignWindow,
  onAssignOperationsManager,
  onSubmitToPlanner,
  onReturnToShip,
  onReloadStale,
}: {
  details: ReviewDetails
  workPlan: WorkPlan | null | undefined
  workPlanLoading: boolean
  workPlanError: unknown
  onRetryWorkPlan: () => void
  options: CruiseStaffOptions | null | undefined
  optionsLoading: boolean
  optionsError: unknown
  onRetryOptions: () => void
  canAssignNeeds: boolean
  canAssignCruiseStaff: boolean
  disabled: boolean
  busy: boolean
  stale: boolean
  error: string
  recoveryNotice?: { tone: 'success' | 'info' | 'warning'; title: string; detail: string }
  activitySection?: ReactNode
  onBack?: () => void
  onAssignServiceNeed: (serviceId: string, userId: string, assigned: boolean) => Promise<void>
  onAssignAreaNeed: (needId: string, userId: string, assigned: boolean) => Promise<void>
  onAssignWindow: (windowId: string, userId: string, assigned: boolean) => Promise<void>
  onAssignOperationsManager: (userId: string) => Promise<void>
  onSubmitToPlanner: () => void
  onReturnToShip: (reason: string) => Promise<void>
  onReloadStale: () => void
}) {
  const [activeTab, setActiveTab] = useState<HrDetailTabKey>('staff')
  const [onlyShortfall, setOnlyShortfall] = useState(false)
  const [modalTarget, setModalTarget] = useState<ActiveModalTarget | null>(null)
  const [showBlockers, setShowBlockers] = useState(false)
  const [returnModalOpen, setReturnModalOpen] = useState(false)
  const [returnReason, setReturnReason] = useState('')
  const [returnError, setReturnError] = useState('')
  const [returnBusy, setReturnBusy] = useState(false)
  const returnLock = useRef(false)

  const current = details.request
  const readiness = useMemo(() => analyzeHrDetailReadiness(details), [details])
  const leadership = useMemo(() => summarizeOperationalLeadership(details.staff), [details.staff])
  const shipManagers = useMemo(
    () => details.staff.filter(member => member.role === 'SHIP_MANAGER'),
    [details.staff],
  )

  const serviceNeeds = useMemo(() => current.serviceNeeds ?? [], [current.serviceNeeds])
  const areaNeeds = useMemo(() => current.needs ?? [], [current.needs])
  const serviceWindows = useMemo(
    () => (workPlan?.windows ?? []).filter(w => w.kind === 'SERVICE'),
    [workPlan],
  )

  const areaNeedStaffIds = useMemo(
    () => new Set(areaNeeds.flatMap(item => item.assignedUserIds)),
    [areaNeeds],
  )
  const usedStaffAcrossPlan = useMemo(
    () =>
      new Set([
        ...serviceNeeds.flatMap(item => item.assignedUserIds),
        ...areaNeeds.flatMap(item => item.assignedUserIds),
      ]),
    [serviceNeeds, areaNeeds],
  )

  const staffName = (userId: string) => {
    const member =
      details.staff.find(staff => staff.userId === userId) ??
      options?.users.find(user => user.userId === userId)
    return member ? displayEmployeeName(member) : 'Chưa cập nhật hồ sơ nhân viên'
  }

  // Unified serving rows (Service needs + Area supplementary needs)
  const unifiedServingRows = useMemo(() => {
    const rows = [
      ...serviceNeeds.map(item => ({
        kind: 'service' as const,
        key: `svc:${item.serviceId}`,
        id: item.serviceId,
        name: item.serviceName,
        subLabel: item.terminalName ? `Dịch vụ · ${item.terminalName}` : 'Dịch vụ',
        areaName: item.areaName,
        requiredCount: item.requiredCount,
        assignedUserIds: item.assignedUserIds,
        uncoveredWindows: item.uncoveredWindowCount ?? 0,
        positionCode: 'ONBOARD_STAFF',
      })),
      ...areaNeeds.map(need => ({
        kind: 'area' as const,
        key: `area:${need.needId}`,
        id: need.needId,
        name: positionLabels[need.positionCode] ?? need.positionCode,
        subLabel: 'Vị trí bổ sung tại khu vực',
        areaName: need.areaName,
        requiredCount: need.requiredCount,
        assignedUserIds: need.assignedUserIds,
        uncoveredWindows: 0,
        positionCode: need.positionCode,
      })),
    ]
    return rows
  }, [serviceNeeds, areaNeeds])

  const shortfallRows = useMemo(
    () =>
      unifiedServingRows.filter(
        row => row.assignedUserIds.length < row.requiredCount || row.uncoveredWindows > 0,
      ),
    [unifiedServingRows],
  )

  const visibleServingRows = onlyShortfall ? shortfallRows : unifiedServingRows

  // Group operational windows by date dd/MM/yyyy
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

  // Modal candidates resolver
  const modalCandidates = useMemo<HrCandidateItem[]>(() => {
    if (!modalTarget || !options?.users) return []
    if (modalTarget.kind === 'ops-manager') {
      const existingOpsIds = new Set(leadership.operationsManagers.map(m => m.userId))
      return options.users
        .filter(u => u.allowedRoles.includes('OPERATIONS_MANAGER') && !existingOpsIds.has(u.userId))
        .map(u => ({ userId: u.userId, username: u.username, fullName: u.fullName }))
    }
    if (modalTarget.kind === 'service') {
      const assignedSet = new Set(modalTarget.assignedIds)
      return options.users
        .filter(
          u =>
            u.allowedRoles.includes('ONBOARD_STAFF') &&
            !assignedSet.has(u.userId) &&
            !areaNeedStaffIds.has(u.userId) &&
            (details.staff.find(s => s.userId === u.userId)?.role ?? 'ONBOARD_STAFF') === 'ONBOARD_STAFF',
        )
        .map(u => ({ userId: u.userId, username: u.username, fullName: u.fullName }))
    }
    if (modalTarget.kind === 'area') {
      return options.users
        .filter(
          u =>
            u.allowedRoles.includes(modalTarget.positionCode) &&
            !usedStaffAcrossPlan.has(u.userId) &&
            (details.staff.find(s => s.userId === u.userId)?.role ?? modalTarget.positionCode) ===
              modalTarget.positionCode,
        )
        .map(u => ({ userId: u.userId, username: u.username, fullName: u.fullName }))
    }
    // window
    const assignedSet = new Set(modalTarget.assignedIds)
    return options.users
      .filter(u => u.allowedRoles.includes('ONBOARD_STAFF') && !assignedSet.has(u.userId))
      .map(u => ({ userId: u.userId, username: u.username, fullName: u.fullName }))
  }, [modalTarget, options, leadership.operationsManagers, areaNeedStaffIds, usedStaffAcrossPlan, details.staff])

  async function handleConfirmReturn() {
    const trimmed = returnReason.trim()
    if (!trimmed) {
      setReturnError('Vui lòng nhập lý do trả phương án về Quản lý tàu.')
      return
    }
    if (returnLock.current || returnBusy || disabled) return
    returnLock.current = true
    setReturnBusy(true)
    setReturnError('')
    try {
      await onReturnToShip(trimmed)
      setReturnModalOpen(false)
      setReturnReason('')
    } catch (cause) {
      setReturnError(staffingError(cause))
    } finally {
      returnLock.current = false
      setReturnBusy(false)
    }
  }

  const depLabel = formatHrDateTime(current.departure)
  const retLabel = formatHrDateTime(current.returning)
  const isStalePlan = Boolean(current.shipPlanStale)
  const headerBadge = isStalePlan
    ? { label: 'Phương án cần cập nhật', tone: 'warning' as const }
    : { label: staffingStatusLabel(current), tone: current.status === 'SENT_TO_HR' ? ('info' as const) : ('neutral' as const) }

  const returnImpact = describeReturnImpact(current, 'HR_RETURN_SHIP')
  const resetSummary = resetImpactCopy(current, 'HR_RETURN_SHIP') || returnImpact.impactSummary

  const tabItems = [
    { key: 'staff' as const, label: 'Nhân sự' },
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
            <div role="status">
              <Badge label={headerBadge.label} tone={headerBadge.tone} />
            </div>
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

      {/* 2. Consolidated Alert Zone */}
      {stale ? (
        <Notice tone="warning" title="Dữ liệu phương án vừa được cập nhật">
          <p>Phiên bản phương án đã thay đổi. Hãy tải lại dữ liệu mới nhất trước khi tiếp tục thao tác.</p>
          <div className={styles.alertActions}>
            <Button tone="secondary" size="compact" autoWidth onClick={onReloadStale}>
              Tải lại phiên bản mới
            </Button>
          </div>
        </Notice>
      ) : isStalePlan ? (
        <Notice tone="warning" title="Phương án cần cập nhật">
          <p>
            Phương án tàu không còn phù hợp với cấu hình hiện tại. Thao tác phân công nhân viên phục vụ, khung giờ và gửi duyệt đang tạm khóa ở chế độ chỉ đọc cho đến khi Quản lý tàu cập nhật lại phương án.
          </p>
          <div className={styles.alertActions}>
            <Button
              size="compact"
              autoWidth
              disabled={disabled}
              onClick={() => {
                setReturnError('')
                setReturnModalOpen(true)
              }}
            >
              Trả về Quản lý tàu
            </Button>
          </div>
        </Notice>
      ) : current.returnReason ? (
        <Notice tone="warning" title="Yêu cầu bổ sung từ bước trước">
          {current.returnReason}
        </Notice>
      ) : null}

      {recoveryNotice && (
        <Notice tone={recoveryNotice.tone} title={recoveryNotice.title}>
          {recoveryNotice.detail}
        </Notice>
      )}
      {error && (
        <Notice tone="error" title="Chưa lưu được thay đổi" role="alert">
          {error}
        </Notice>
      )}

      {/* 3. Compact 4-Group Progress Strip */}
      <section className={styles.progressStrip} aria-label="Tóm tắt tiến độ phân công nhân sự">
        <div className={styles.progressCell}>
          <span className={styles.progressLabel}>Nhân sự quản lý</span>
          <div className={styles.progressValueRow}>
            <Badge
              label={readiness.hasOperationsManager ? 'Đủ Quản lý vận hành' : 'Thiếu Quản lý vận hành'}
              tone={readiness.hasOperationsManager ? 'success' : 'warning'}
            />
          </div>
          <span className={styles.progressSub}>
            {readiness.hasShipManager ? 'Đã có Quản lý tàu' : 'Chưa có Quản lý tàu'}
          </span>
        </div>

        <div className={styles.progressCell}>
          <span className={styles.progressLabel}>Dịch vụ và khu vực</span>
          <div className={styles.progressValueRow}>
            {readiness.unknownServiceDemand ? (
              <Badge label="Chưa xác định" tone="warning" />
            ) : readiness.progress.noServiceOrAreaDemand ? (
              <span className={styles.progressValue}>Không có nhu cầu</span>
            ) : (
              <>
                <span className={styles.progressValue}>
                  {readiness.progress.totalSlotsAssigned}/{readiness.progress.totalSlotsRequired} lượt
                </span>
                <Badge
                  label={readiness.progress.totalSlotsGap === 0 ? 'Đủ nhu cầu' : `Thiếu ${readiness.progress.totalSlotsGap}`}
                  tone={readiness.progress.totalSlotsGap === 0 ? 'success' : 'warning'}
                />
              </>
            )}
          </div>
          {!readiness.progress.noServiceOrAreaDemand && !readiness.unknownServiceDemand && (
            <span className={styles.progressSub}>
              {readiness.uniqueAssignedServiceAndAreaUsers} nhân viên đang được phân công
            </span>
          )}
        </div>

        <div className={styles.progressCell}>
          <span className={styles.progressLabel}>Khung giờ vận hành</span>
          <div className={styles.progressValueRow}>
            {!readiness.progress.hasWindowData && serviceWindows.length === 0 ? (
              <span className={styles.progressValue}>Không có nhu cầu</span>
            ) : (
              <Badge
                label={
                  readiness.progress.uncoveredWindowCount > 0
                    ? `Thiếu ${readiness.progress.uncoveredWindowCount}/${readiness.progress.totalWindowCount || serviceWindows.length}`
                    : `Đủ ${readiness.progress.totalWindowCount || serviceWindows.length} khung giờ`
                }
                tone={readiness.progress.uncoveredWindowCount > 0 ? 'warning' : 'success'}
              />
            )}
          </div>
          <span className={styles.progressSub}>
            {readiness.progress.hasWindowData || serviceWindows.length > 0
              ? 'Theo lịch vận hành dịch vụ'
              : 'Không áp dụng'}
          </span>
        </div>

        <div className={styles.progressCell}>
          <span className={styles.progressLabel}>Hoạt động và tour bờ</span>
          <div className={styles.progressValueRow}>
            {readiness.activityCount === 0 ? (
              <span className={styles.progressValue}>Không có nhu cầu</span>
            ) : readiness.unknownActivityDemand ? (
              <Badge label="Chưa xác định" tone="warning" />
            ) : (
              <>
                <span className={styles.progressValue}>
                  {readiness.coveredActivitiesCount}/{readiness.activityCount} ca
                </span>
                <Badge
                  label={readiness.missingActivitiesCount === 0 ? 'Đủ người' : `Thiếu ${readiness.missingActivitiesCount} ca`}
                  tone={readiness.missingActivitiesCount === 0 ? 'success' : 'warning'}
                />
              </>
            )}
          </div>
          <span className={styles.progressSub}>
            {readiness.activityCount > 0 ? 'Hoạt động trên tàu & tour bờ' : 'Không áp dụng'}
          </span>
        </div>
      </section>

      {/* 4. Semantic Tabs */}
      <Tabs
        id="hr-staffing-detail-tabs"
        label="Chi tiết phân công nhân sự"
        value={activeTab}
        items={tabItems}
        onChange={setActiveTab}
      />

      <div
        id={`hr-staffing-detail-tabs-panel-${activeTab}`}
        role="tabpanel"
        aria-labelledby={`hr-staffing-detail-tabs-tab-${activeTab}`}
        tabIndex={0}
      >
        {activeTab === 'staff' && (
          <div className={styles.tabPanel}>
            {/* Nhân sự quản lý */}
            <section className={styles.sectionBlock} aria-labelledby="hr-leadership-heading">
              <div className={styles.sectionHeader}>
                <h2 id="hr-leadership-heading" className={styles.sectionTitle}>Nhân sự quản lý</h2>
                <span className={styles.sectionMeta}>Quản lý vận hành là điều kiện bắt buộc trước khi gửi phương án</span>
              </div>

              <DataTable
                label="Danh sách nhân sự quản lý chuyến"
                headers={['Vị trí', 'Người phụ trách', 'Tình trạng', 'Thao tác']}
              >
                <tr>
                  <th scope="row">Quản lý tàu</th>
                  <td>
                    {shipManagers.length > 0 ? (
                      shipManagers.map(m => displayEmployeeName(m)).join(', ')
                    ) : (
                      <span className={styles.cellSecondary}>Chưa phân công</span>
                    )}
                  </td>
                  <td>
                    <Badge
                      label={shipManagers.length > 0 ? 'Đã phân công' : 'Chưa phân công'}
                      tone={shipManagers.length > 0 ? 'success' : 'neutral'}
                    />
                  </td>
                  <td>
                    <span className={styles.cellSecondary}>Quản lý tại tab Quản lý tàu</span>
                  </td>
                </tr>

                <tr>
                  <th scope="row">
                    <span className={styles.cellPrimary}>Quản lý vận hành</span>
                    <span className={styles.cellSecondary}>Bắt buộc cho chuyến khởi hành</span>
                  </th>
                  <td>
                    {leadership.hasOperationsManager ? (
                      leadership.operationsManagers.map(m => displayEmployeeName(m)).join(', ')
                    ) : (
                      <span className={styles.cellSecondary}>Chưa phân công</span>
                    )}
                  </td>
                  <td>
                    <Badge
                      label={leadership.hasOperationsManager ? 'Đã phân công' : 'Còn thiếu'}
                      tone={leadership.hasOperationsManager ? 'success' : 'warning'}
                    />
                  </td>
                  <td>
                    {canAssignCruiseStaff ? (
                      <Button
                        tone={leadership.hasOperationsManager ? 'secondary' : 'primary'}
                        size="compact"
                        autoWidth
                        disabled={busy || stale}
                        onClick={() => setModalTarget({ kind: 'ops-manager' })}
                      >
                        {leadership.hasOperationsManager ? 'Thêm người' : 'Phân công'}
                      </Button>
                    ) : (
                      <span className={styles.cellSecondary}>Chỉ đọc</span>
                    )}
                  </td>
                </tr>

                {leadership.hasCaptain && (
                  <tr>
                    <th scope="row">
                      <span className={styles.cellPrimary}>Thuyền trưởng</span>
                      <span className={styles.cellSecondary}>Vai trò tách biệt với Quản lý vận hành</span>
                    </th>
                    <td>{leadership.captains.map(m => displayEmployeeName(m)).join(', ')}</td>
                    <td>
                      <Badge label="Đã phân công" tone="info" />
                    </td>
                    <td>
                      <span className={styles.cellSecondary}>—</span>
                    </td>
                  </tr>
                )}
              </DataTable>
            </section>

            {/* Nhân viên phục vụ */}
            <section className={styles.sectionBlock} aria-labelledby="hr-serving-heading">
              <div className={styles.sectionHeader}>
                <div>
                  <h2 id="hr-serving-heading" className={styles.sectionTitle}>Nhân viên phục vụ</h2>
                  {isStalePlan && (
                    <span className={styles.sectionMeta}>
                      Chế độ chỉ đọc vì phương án tàu đã thay đổi.
                    </span>
                  )}
                </div>
                {unifiedServingRows.length > 0 && (
                  <div className={styles.filterGroup} role="group" aria-label="Lọc nhu cầu nhân viên phục vụ">
                    <Button
                      size="compact"
                      autoWidth
                      tone={!onlyShortfall ? 'primary' : 'secondary'}
                      onClick={() => setOnlyShortfall(false)}
                    >
                      Tất cả ({unifiedServingRows.length})
                    </Button>
                    <Button
                      size="compact"
                      autoWidth
                      tone={onlyShortfall ? 'primary' : 'secondary'}
                      onClick={() => setOnlyShortfall(true)}
                    >
                      Còn thiếu ({shortfallRows.length})
                    </Button>
                  </div>
                )}
              </div>

              {optionsError ? (
                <Notice tone="error" title="Chưa tải được danh sách ứng viên">
                  <p>{staffingError(optionsError)}</p>
                  <Button tone="secondary" size="compact" autoWidth onClick={onRetryOptions}>
                    Thử lại
                  </Button>
                </Notice>
              ) : null}

              {unifiedServingRows.length === 0 ? (
                <Empty title="Không có nhu cầu nhân viên phục vụ theo dịch vụ hoặc khu vực" />
              ) : visibleServingRows.length === 0 ? (
                <Empty title="Tất cả vị trí dịch vụ và khu vực đã đáp ứng nhu cầu hiện tại">
                  <Button tone="secondary" size="compact" autoWidth onClick={() => setOnlyShortfall(false)}>
                    Xem tất cả ({unifiedServingRows.length})
                  </Button>
                </Empty>
              ) : (
                <DataTable
                  label="Bảng phân công nhân viên phục vụ theo dịch vụ và khu vực"
                  headers={['Dịch vụ / Vị trí', 'Khu vực', 'Nhu cầu', 'Nhân viên đã phân công', 'Thao tác']}
                >
                  {visibleServingRows.map(row => {
                    const gap = Math.max(0, row.requiredCount - row.assignedUserIds.length)
                    const covered = gap === 0 && row.uncoveredWindows === 0
                    return (
                      <tr key={row.key}>
                        <th scope="row">
                          <span className={styles.cellPrimary}>{row.name}</span>
                          <span className={styles.cellSecondary}>{row.subLabel}</span>
                        </th>
                        <td>{row.areaName}</td>
                        <td>
                          <Badge
                            label={
                              covered
                                ? `${row.assignedUserIds.length}/${row.requiredCount} · Đủ`
                                : gap > 0
                                  ? `${row.assignedUserIds.length}/${row.requiredCount} · Thiếu ${gap}`
                                  : `Thiếu ${row.uncoveredWindows} khung giờ`
                            }
                            tone={covered ? 'success' : 'warning'}
                          />
                        </td>
                        <td>
                          {row.assignedUserIds.length === 0 ? (
                            <span className={styles.cellSecondary}>Chưa phân công</span>
                          ) : (
                            <div className={styles.staffChips}>
                              {row.assignedUserIds.map(uid => (
                                <span
                                  key={uid}
                                  className={`${styles.staffChip} ${isStalePlan ? styles.staffChipStale : ''}`}
                                >
                                  <span>{staffName(uid)}</span>
                                  {canAssignNeeds && (
                                    <button
                                      type="button"
                                      className={styles.chipRemoveBtn}
                                      disabled={disabled}
                                      aria-label={`Gỡ ${staffName(uid)} khỏi ${row.name}`}
                                      onClick={() => {
                                        if (row.kind === 'service') {
                                          void onAssignServiceNeed(row.id, uid, false)
                                        } else {
                                          void onAssignAreaNeed(row.id, uid, false)
                                        }
                                      }}
                                    >
                                      Gỡ
                                    </button>
                                  )}
                                </span>
                              ))}
                            </div>
                          )}
                        </td>
                        <td>
                          {canAssignNeeds ? (
                            gap > 0 ? (
                              <Button
                                tone="secondary"
                                size="compact"
                                autoWidth
                                disabled={disabled || optionsLoading}
                                onClick={() => {
                                  if (row.kind === 'service') {
                                    setModalTarget({
                                      kind: 'service',
                                      serviceId: row.id,
                                      serviceName: row.name,
                                      areaName: row.areaName,
                                      missingCount: gap,
                                      assignedIds: row.assignedUserIds,
                                    })
                                  } else {
                                    setModalTarget({
                                      kind: 'area',
                                      needId: row.id,
                                      areaName: row.areaName,
                                      positionCode: row.positionCode,
                                      missingCount: gap,
                                      assignedIds: row.assignedUserIds,
                                    })
                                  }
                                }}
                              >
                                Thêm nhân viên
                              </Button>
                            ) : (
                              <span className={styles.cellSecondary}>Đã đủ</span>
                            )
                          ) : (
                            <span className={styles.cellSecondary}>Chỉ đọc</span>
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
            <section className={styles.sectionBlock} aria-labelledby="hr-windows-heading">
              <div className={styles.sectionHeader}>
                <h2 id="hr-windows-heading" className={styles.sectionTitle}>Khung giờ vận hành dịch vụ</h2>
                <span className={styles.sectionMeta}>Định dạng 24h · Phân công trực tiếp theo từng khung giờ</span>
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
                <Empty title="Không có khung giờ vận hành dịch vụ cần phân công" />
              ) : (
                windowsByDay.map(([dayLabel, windowsInDay]) => (
                  <div key={dayLabel} className={styles.dayGroup}>
                    <div className={styles.dayHeading}>
                      <h4>Ngày {dayLabel}</h4>
                      <span className={styles.sectionMeta}>{windowsInDay.length} khung giờ</span>
                    </div>
                    <DataTable
                      label={`Khung giờ vận hành ngày ${dayLabel}`}
                      headers={['Dịch vụ', 'Giờ vận hành (24h)', 'Nhu cầu', 'Nhân viên đã phân công', 'Thao tác']}
                    >
                      {windowsInDay.map(win => {
                        const reqCount = win.requiredStaffCount ?? 1
                        const assignedIds = win.userIds ?? []
                        const gap = Math.max(0, reqCount - assignedIds.length)
                        const covered = gap === 0
                        const startT = formatHrTime24(win.startsAt)
                        const endT = formatHrTime24(win.endsAt)
                        const timeRange = startT && endT ? `${startT} – ${endT}` : '—'

                        return (
                          <tr key={win.windowId}>
                            <th scope="row">{win.name}</th>
                            <td style={{ fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' }}>
                              {timeRange}
                            </td>
                            <td>
                              <Badge
                                label={`${assignedIds.length}/${reqCount} người`}
                                tone={covered ? 'success' : 'warning'}
                              />
                            </td>
                            <td>
                              {assignedIds.length === 0 ? (
                                <span className={styles.cellSecondary}>Chưa phân công</span>
                              ) : (
                                <div className={styles.staffChips}>
                                  {assignedIds.map(uid => {
                                    const label = win.staff?.find(s => s.userId === uid)?.fullName || staffName(uid)
                                    return (
                                      <span key={uid} className={styles.staffChip}>
                                        <span>{label}</span>
                                        {canAssignNeeds && (
                                          <button
                                            type="button"
                                            className={styles.chipRemoveBtn}
                                            disabled={disabled}
                                            aria-label={`Gỡ ${label} khỏi khung giờ ${win.name}`}
                                            onClick={() => void onAssignWindow(win.windowId, uid, false)}
                                          >
                                            Gỡ
                                          </button>
                                        )}
                                      </span>
                                    )
                                  })}
                                </div>
                              )}
                            </td>
                            <td>
                              {canAssignNeeds ? (
                                <Button
                                  tone="secondary"
                                  size="compact"
                                  autoWidth
                                  disabled={disabled || optionsLoading}
                                  onClick={() =>
                                    setModalTarget({
                                      kind: 'window',
                                      windowId: win.windowId,
                                      serviceName: win.name,
                                      windowLabel: `${dayLabel} · ${timeRange}`,
                                      missingCount: gap,
                                      assignedIds,
                                    })
                                  }
                                >
                                  Thêm nhân viên
                                </Button>
                              ) : (
                                <span className={styles.cellSecondary}>Chỉ đọc</span>
                              )}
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
            {canAssignNeeds && !stale && activitySection ? (
              activitySection
            ) : (
              <section className={styles.sectionBlock} aria-labelledby="hr-activities-readonly-heading">
                <div className={styles.sectionHeader}>
                  <h2 id="hr-activities-readonly-heading" className={styles.sectionTitle}>
                    Hoạt động và tour bờ
                  </h2>
                  {isStalePlan && (
                    <span className={styles.sectionMeta}>Chỉ đọc do phương án tàu đã thay đổi</span>
                  )}
                </div>

                {details.activities.length === 0 ? (
                  <Empty title="Không có hoạt động hoặc tour bờ cần phân công" />
                ) : (
                  <DataTable
                    label="Danh sách hoạt động và tour bờ"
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
            )}
          </div>
        )}

        {activeTab === 'ship' && <HrShipReference details={details} />}
      </div>

      {/* 5. Sticky Bottom Action Bar */}
      <footer className={styles.actionBar} role="region" aria-label="Thao tác bàn giao phương án">
        <div className={styles.actionBarRow}>
          <div className={styles.actionBarStatus}>
            {isStalePlan ? (
              <>
                <Badge label="Phương án cần cập nhật" tone="warning" />
                <span>Cần trả phương án về Quản lý tàu trước khi tiếp tục phân công.</span>
              </>
            ) : readiness.canSubmitToPlanner ? (
              <>
                <Badge label="Sẵn sàng gửi duyệt" tone="success" />
                <span>Các điều kiện kiểm tra hiện tại đã đáp ứng.</span>
              </>
            ) : (
              <>
                <Badge label={`Còn ${readiness.blockers.length} điều kiện chưa đạt`} tone="warning" />
                <Button
                  tone="text"
                  size="compact"
                  autoWidth
                  onClick={() => setShowBlockers(prev => !prev)}
                >
                  {showBlockers ? 'Ẩn danh sách' : 'Xem điều kiện còn thiếu'}
                </Button>
              </>
            )}
          </div>

          <div className={styles.actionBarButtons}>
            {isStalePlan ? (
              <Button
                disabled={disabled}
                onClick={() => {
                  setReturnError('')
                  setReturnModalOpen(true)
                }}
              >
                Trả về Quản lý tàu
              </Button>
            ) : (
              <>
                <Button
                  tone="secondary"
                  disabled={disabled}
                  onClick={() => {
                    setReturnError('')
                    setReturnModalOpen(true)
                  }}
                >
                  Trả về Quản lý tàu
                </Button>
                <Button
                  busy={busy}
                  disabled={disabled || !readiness.canSubmitToPlanner}
                  onClick={onSubmitToPlanner}
                >
                  Gửi Quản lý lịch trình
                </Button>
              </>
            )}
          </div>
        </div>

        {!isStalePlan && !readiness.canSubmitToPlanner && showBlockers && (
          <ul className={styles.blockerList} aria-label="Danh sách điều kiện chưa đáp ứng">
            {readiness.blockers.map(blocker => (
              <li key={blocker.key} className={styles.blockerItem}>
                <span>{blocker.label}</span>
                <Button
                  tone="text"
                  size="compact"
                  autoWidth
                  onClick={() => {
                    setActiveTab(blocker.targetTab)
                    setShowBlockers(false)
                  }}
                >
                  Đi tới mục này
                </Button>
              </li>
            ))}
          </ul>
        )}
      </footer>

      {/* Reusable Assignment Modal */}
      {modalTarget && (
        <HrAssignmentModal
          title={
            modalTarget.kind === 'ops-manager'
              ? 'Phân công Quản lý vận hành'
              : modalTarget.kind === 'window'
                ? 'Phân công nhân viên theo khung giờ'
                : 'Phân công nhân viên phục vụ'
          }
          taskName={
            modalTarget.kind === 'ops-manager'
              ? `${current.cruiseName} (${current.cruiseCode})`
              : modalTarget.kind === 'service'
                ? modalTarget.serviceName
                : modalTarget.kind === 'area'
                  ? positionLabels[modalTarget.positionCode] ?? modalTarget.positionCode
                  : modalTarget.serviceName
          }
          areaName={
            modalTarget.kind === 'service' || modalTarget.kind === 'area'
              ? modalTarget.areaName
              : undefined
          }
          windowLabel={modalTarget.kind === 'window' ? modalTarget.windowLabel : undefined}
          missingCount={modalTarget.kind !== 'ops-manager' ? modalTarget.missingCount : undefined}
          candidates={modalCandidates}
          loading={optionsLoading}
          loadError={optionsError ? staffingError(optionsError) : undefined}
          onRetryLoad={onRetryOptions}
          emptyTitle={
            modalTarget.kind === 'ops-manager'
              ? 'Chưa có Quản lý vận hành phù hợp'
              : 'Chưa có nhân viên phục vụ phù hợp'
          }
          onClose={() => setModalTarget(null)}
          onConfirm={async userId => {
            if (modalTarget.kind === 'ops-manager') {
              await onAssignOperationsManager(userId)
            } else if (modalTarget.kind === 'service') {
              await onAssignServiceNeed(modalTarget.serviceId, userId, true)
            } else if (modalTarget.kind === 'area') {
              await onAssignAreaNeed(modalTarget.needId, userId, true)
            } else {
              await onAssignWindow(modalTarget.windowId, userId, true)
            }
          }}
        />
      )}

      {/* Return to Ship Manager Modal */}
      {returnModalOpen && (
        <Modal
          title="Trả phương án về Quản lý tàu"
          busy={returnBusy}
          protectChanges={Boolean(returnReason.trim())}
          onClose={() => {
            if (!returnBusy) setReturnModalOpen(false)
          }}
          footer={
            <>
              <Button
                tone="secondary"
                disabled={returnBusy}
                data-overlay-dismiss
                onClick={() => setReturnModalOpen(false)}
              >
                Hủy
              </Button>
              <Button
                busy={returnBusy}
                disabled={returnBusy || !returnReason.trim()}
                onClick={() => void handleConfirmReturn()}
              >
                {returnBusy ? 'Đang gửi…' : 'Xác nhận trả về'}
              </Button>
            </>
          }
        >
          <div className={styles.modalBody}>
            <Notice tone="warning" title="Tác động khi trả phương án">
              {resetSummary}
            </Notice>
            {returnError && (
              <Notice tone="error" title="Chưa thể trả phương án" role="alert">
                {returnError}
              </Notice>
            )}
            <Field
              htmlFor="hr-return-ship-reason"
              label="Lý do trả phương án *"
              hint="Nêu rõ nội dung cần Quản lý tàu rà soát hoặc cập nhật lại."
            >
              <textarea
                id="hr-return-ship-reason"
                rows={3}
                required
                disabled={returnBusy}
                value={returnReason}
                onChange={event => {
                  setReturnReason(event.target.value)
                  if (returnError) setReturnError('')
                }}
              />
            </Field>
          </div>
        </Modal>
      )}
    </div>
  )
}
