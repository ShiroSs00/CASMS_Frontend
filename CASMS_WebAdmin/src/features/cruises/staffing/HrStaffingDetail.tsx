import { useMemo, useRef, useState } from 'react'
import { Badge, Button, DataTable, Empty, Field, Modal, Notice, Tabs } from '@/shared/ui'
import { HrPagination } from '@/shared/ui/HrPagination'
import type { CruiseStaffOptions } from '../api/cruise-staff-api'
import { describeReturnImpact } from '../model/preparation-review-model'
import { displayEmployeeName, summarizeOperationalLeadership } from './employee-identity'
import {
  analyzeHrDetailReadiness,
  describeTrackingRow,
  formatHrDateTime,
  type HrDetailTabKey,
} from './hr-staffing-model'
import { HrAssignmentModal, type HrCandidateItem } from './HrAssignmentModal'
import { HrShiftCandidateModal } from './HrShiftCandidateModal'
import { HrStaffingSchedule, type HrScheduleItem } from './HrStaffingSchedule'
import { ShipManagerAssignmentModal } from './ShipManagerAssignmentModal'
import { resetImpactCopy } from './ship-review'
import {
  positionLabels,
  staffingApi,
  staffingError,
  type ReviewDetails,
  type WorkPlan,
} from './staffing-api'
import styles from './HrStaffingDetail.module.css'

const TABLE_PAGE_OPTIONS = [10, 20] as const

type ActiveModalTarget =
  | { kind: 'ops-manager' }
  | { kind: 'service'; serviceId: string; serviceName: string; areaName: string; missingCount: number; assignedIds: string[] }
  | { kind: 'area'; needId: string; areaName: string; positionCode: string; missingCount: number; assignedIds: string[] }
  | { kind: 'window'; windowId: string; serviceName: string; windowLabel: string; missingCount: number; assignedIds: string[] }

type ShiftModalTarget = {
  kind: 'ONBOARD' | 'SHORE'
  resourceId: string
  definitionId: string
  shiftName: string
  windowLabel: string
  missingCount: number
}

export function HrStaffingDetail({
  details,
  readOnly,
  cruiseNeedsShipManager = false,
  detailExpanded = false,
  onToggleExpand,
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
  returnDisabled,
  returnDisabledReason,
  busy,
  stale,
  error,
  recoveryNotice,
  onBack,
  onChangedAll,
  onAssignServiceNeed,
  onAssignAreaNeed,
  onAssignWindow,
  onAssignOperationsManager,
  onSubmitToPlanner,
  onReturnToShip,
  onReloadStale,
}: {
  details: ReviewDetails
  readOnly: boolean
  cruiseNeedsShipManager?: boolean
  detailExpanded?: boolean
  onToggleExpand?: () => void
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
  returnDisabled: boolean
  returnDisabledReason?: string
  busy: boolean
  stale: boolean
  error: string
  recoveryNotice?: { tone: 'success' | 'info' | 'warning'; title: string; detail: string }
  onBack?: () => void
  onChangedAll: () => void
  onAssignServiceNeed: (serviceId: string, userId: string, assigned: boolean) => Promise<void>
  onAssignAreaNeed: (needId: string, userId: string, assigned: boolean) => Promise<void>
  onAssignWindow: (windowId: string, userId: string, assigned: boolean) => Promise<void>
  onAssignOperationsManager: (userId: string) => Promise<void>
  onSubmitToPlanner: () => void
  onReturnToShip: (reason: string) => Promise<void>
  onReloadStale: () => void
}) {
  const current = details.request
  const serviceNeeds = useMemo(() => current.serviceNeeds ?? [], [current.serviceNeeds])
  const areaNeeds = useMemo(() => current.needs ?? [], [current.needs])

  const readiness = useMemo(
    () =>
      analyzeHrDetailReadiness(details, {
        data: workPlan,
        loading: workPlanLoading,
        error: workPlanError,
      }),
    [details, workPlan, workPlanLoading, workPlanError],
  )
  const tracking = useMemo(() => describeTrackingRow(current), [current])
  const leadership = useMemo(() => summarizeOperationalLeadership(details.staff), [details.staff])
  const shipManagers = useMemo(
    () => details.staff.filter(member => member.role === 'SHIP_MANAGER'),
    [details.staff],
  )

  const [activeTab, setActiveTab] = useState<HrDetailTabKey>('overview')
  const [servingFilter, setServingFilter] = useState<'ALL' | 'MISSING' | 'MET'>('ALL')
  const [servingSearch, setServingSearch] = useState('')
  const [servingPage, setServingPage] = useState(1)
  const [servingPageSize, setServingPageSize] = useState<number>(10)

  const [modalTarget, setModalTarget] = useState<ActiveModalTarget | null>(null)
  const [shiftModalTarget, setShiftModalTarget] = useState<ShiftModalTarget | null>(null)
  const [shipManagerModalOpen, setShipManagerModalOpen] = useState(false)
  const [showBlockers, setShowBlockers] = useState(false)
  const [returnModalOpen, setReturnModalOpen] = useState(false)
  const [returnReason, setReturnReason] = useState('')
  const [returnError, setReturnError] = useState('')
  const [returnBusy, setReturnBusy] = useState(false)
  const [shiftRemoveBusy, setShiftRemoveBusy] = useState(false)
  const [shiftRemoveError, setShiftRemoveError] = useState('')
  const returnLock = useRef(false)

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

  // Unified serving needs (Service + Area)
  const unifiedServingRows = useMemo(
    () => [
      ...serviceNeeds.map(item => ({
        kind: 'service' as const,
        key: `svc:${item.serviceId}`,
        id: item.serviceId,
        name: item.serviceName,
        areaName: item.areaName,
        requiredCount: item.requiredCount,
        assignedUserIds: item.assignedUserIds,
        positionCode: 'ONBOARD_STAFF',
      })),
      ...areaNeeds.map(need => ({
        kind: 'area' as const,
        key: `area:${need.needId}`,
        id: need.needId,
        name: positionLabels[need.positionCode] ?? need.positionCode,
        areaName: need.areaName,
        requiredCount: need.requiredCount,
        assignedUserIds: need.assignedUserIds,
        positionCode: need.positionCode,
      })),
    ],
    [serviceNeeds, areaNeeds],
  )

  const normalizedServingSearch = servingSearch.trim().toLocaleLowerCase('vi')
  const filteredServingRows = useMemo(
    () =>
      unifiedServingRows.filter(row => {
        const missing = row.assignedUserIds.length < row.requiredCount
        if (servingFilter === 'MISSING' && !missing) return false
        if (servingFilter === 'MET' && missing) return false
        if (!normalizedServingSearch) return true
        return (
          row.name.toLocaleLowerCase('vi').includes(normalizedServingSearch) ||
          row.areaName.toLocaleLowerCase('vi').includes(normalizedServingSearch)
        )
      }),
    [unifiedServingRows, servingFilter, normalizedServingSearch],
  )

  const servingTotalPages = Math.max(1, Math.ceil(filteredServingRows.length / servingPageSize))
  const safeServingPage = Math.min(servingPage, servingTotalPages)
  const pagedServingRows = filteredServingRows.slice(
    (safeServingPage - 1) * servingPageSize,
    safeServingPage * servingPageSize,
  )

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
    if (returnLock.current || returnBusy || returnDisabled) return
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

  async function handleRemoveActivityShift(kind: 'ONBOARD' | 'SHORE', resourceId: string, userId: string) {
    if (shiftRemoveBusy || disabled) return
    setShiftRemoveBusy(true)
    setShiftRemoveError('')
    try {
      await staffingApi.unassignShift(current.cruiseId, userId, kind, resourceId)
      onChangedAll()
    } catch (cause) {
      setShiftRemoveError(staffingError(cause))
    } finally {
      setShiftRemoveBusy(false)
    }
  }

  function handleOpenServiceWindowModal(item: HrScheduleItem) {
    if (!item.windowId) return
    const gap = item.requiredCount !== null ? Math.max(0, item.requiredCount - item.assignedIds.length) : 1
    setModalTarget({
      kind: 'window',
      windowId: item.windowId,
      serviceName: item.name,
      windowLabel: item.dateKey ? `${item.dateKey} · ${item.fullTimeLabel}` : item.fullTimeLabel,
      missingCount: gap,
      assignedIds: item.assignedIds,
    })
  }

  function handleOpenActivityShiftModal(item: HrScheduleItem) {
    if (!item.resourceId || !item.definitionId) return
    const gap = item.requiredCount !== null ? Math.max(0, item.requiredCount - item.assignedIds.length) : 1
    setShiftModalTarget({
      kind: item.kind === 'SHORE_EXCURSION' ? 'SHORE' : 'ONBOARD',
      resourceId: item.resourceId,
      definitionId: item.definitionId,
      shiftName: item.name,
      windowLabel: item.dateKey ? `${item.dateKey} · ${item.fullTimeLabel}` : item.fullTimeLabel,
      missingCount: gap,
    })
  }

  const isStalePlan = Boolean(current.shipPlanStale)
  const depLabel = formatHrDateTime(current.departure)
  const retLabel = formatHrDateTime(current.returning)
  const showShipName =
    Boolean(details.ship?.name) &&
    details.ship!.name.trim().toLocaleLowerCase('vi') !== current.cruiseName.trim().toLocaleLowerCase('vi')

  const returnImpact = describeReturnImpact(current, 'HR_RETURN_SHIP')
  const resetSummary = resetImpactCopy(current, 'HR_RETURN_SHIP') || returnImpact.impactSummary

  const readOnlyIssues = useMemo(() => {
    const list: string[] = []
    if (readiness.progress.shipPlanStale) list.push('Phương án tàu đã thay đổi')
    if (!readiness.hasOperationsManager) list.push('Thiếu Quản lý vận hành')
    if (readiness.progress.totalSlotsGap > 0) list.push(`Thiếu ${readiness.progress.totalSlotsGap} lượt nhân viên phục vụ`)
    if (readiness.windowReadiness === 'UNMET') {
      list.push(
        readiness.totalWindowsCount > 0
          ? `Khung giờ dịch vụ: ${readiness.coveredWindowsCount}/${readiness.totalWindowsCount} đáp ứng`
          : 'Còn khung giờ vận hành chưa đủ nhân viên',
      )
    }
    if (readiness.missingActivitiesCount > 0) list.push(`Thiếu ${readiness.missingActivitiesCount} ca hoạt động / tour bờ`)
    return list
  }, [readiness])

  const tabItems: { key: HrDetailTabKey; label: string }[] = [
    { key: 'overview', label: 'Tổng quan' },
    { key: 'assign', label: 'Phân công' },
    { key: 'schedule', label: 'Lịch làm việc' },
  ]

  // Single-source-of-truth overview summary strings (eliminates contradictory text!)
  const servingSummaryText =
    readiness.servingReadiness === 'NOT_APPLICABLE'
      ? 'Không áp dụng'
      : readiness.servingReadiness === 'UNKNOWN'
        ? 'Chưa xác định'
        : `${readiness.progress.totalSlotsAssigned}/${readiness.progress.totalSlotsRequired} lượt đáp ứng`

  const windowSummaryText =
    readiness.windowReadiness === 'NOT_APPLICABLE'
      ? 'Không áp dụng'
      : readiness.windowReadiness === 'UNKNOWN'
        ? 'Chưa xác định'
        : `${readiness.coveredWindowsCount}/${readiness.totalWindowsCount} khung giờ đáp ứng`

  const activitySummaryText =
    readiness.activityReadiness === 'NOT_APPLICABLE'
      ? 'Không áp dụng'
      : readiness.activityReadiness === 'UNKNOWN'
        ? 'Chưa xác định'
        : `${readiness.coveredActivitiesCount}/${readiness.activityCount} ca đáp ứng`

  return (
    <div className={styles.detailWorkspace}>
      {/* 1. Header — real workflow status, no duplicate title/status */}
      <header className={styles.header}>
        <div className={styles.headerCopy}>
          <div className={styles.headerTitleRow}>
            <h2 className={styles.headerTitle}>{current.cruiseName}</h2>
            <div role="status">
              <Badge
                label={current.status === 'SENT_TO_HR' ? 'Chờ phân công' : tracking.recordStatusLabel}
                tone={
                  current.status === 'OPS_APPROVED'
                    ? readOnlyIssues.length > 0
                      ? 'warning'
                      : 'success'
                    : current.status === 'SENT_TO_HR'
                      ? 'info'
                      : tracking.recordStatusTone
                }
              />
            </div>
          </div>
          <div className={styles.headerMeta}>
            <span className={styles.headerMetaItem}>{current.cruiseCode}</span>
            {showShipName && (
              <>
                <span className={styles.headerMetaSep} aria-hidden="true">·</span>
                <span className={styles.headerMetaItem}>Tàu {details.ship!.name}</span>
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
            {readOnly && (
              <>
                <span className={styles.headerMetaSep} aria-hidden="true">·</span>
                <span className={styles.headerMetaItem}>{tracking.currentStepLabel}</span>
              </>
            )}
          </div>
        </div>
        <div className={styles.headerActions}>
          {onToggleExpand && (
            <Button
              tone="secondary"
              size="compact"
              autoWidth
              className={styles.desktopExpandBtn}
              onClick={onToggleExpand}
            >
              {detailExpanded ? 'Hiện danh sách' : 'Mở rộng'}
            </Button>
          )}
          {onBack && (
            <Button
              tone="secondary"
              size="compact"
              autoWidth
              className={styles.narrowBackBtn}
              onClick={onBack}
            >
              Danh sách chuyến
            </Button>
          )}
        </div>
      </header>

      {/* 2. Single Consolidated Alert Zone */}
      {stale ? (
        <Notice tone="warning" title="Dữ liệu phương án vừa được cập nhật">
          <p>Phiên bản phương án đã thay đổi. Tải lại dữ liệu mới nhất trước khi tiếp tục.</p>
          <div className={styles.alertActions}>
            <Button tone="secondary" size="compact" autoWidth onClick={onReloadStale}>
              Tải lại phiên bản mới
            </Button>
          </div>
        </Notice>
      ) : isStalePlan ? (
        <Notice tone="warning" title="Phương án tàu đã thay đổi">
          Cần Quản lý tàu cập nhật trước khi tiếp tục phân công.
          {readOnly ? ' Hồ sơ hiện ở chế độ chỉ đọc đối với Quản lý nhân sự.' : ''}
        </Notice>
      ) : readOnly && readOnlyIssues.length > 0 ? (
        <Notice tone="warning" title="Hồ sơ cần rà soát">
          {readOnlyIssues.join(' · ')}.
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
      {(error || shiftRemoveError) && (
        <Notice tone="error" title="Chưa lưu được thay đổi" role="alert">
          {error || shiftRemoveError}
        </Notice>
      )}

      {/* 3. Internal Detail Navigation: Tổng quan | Phân công | Lịch làm việc */}
      <Tabs
        id="hr-cruise-detail-views"
        label="Góc nhìn chi tiết chuyến"
        value={activeTab}
        items={tabItems}
        onChange={setActiveTab}
      />

      <div
        id={`hr-cruise-detail-views-panel-${activeTab}`}
        role="tabpanel"
        aria-labelledby={`hr-cruise-detail-views-tab-${activeTab}`}
        tabIndex={0}
      >
        {/* VIEW 1: TỔNG QUAN */}
        {activeTab === 'overview' && (
          <section className={styles.sectionBlock} aria-label="Tổng quan tình trạng nhân sự chuyến">
            <ul className={styles.overviewList}>
              <li className={styles.overviewRow}>
                <span className={styles.overviewLabel}>Quản lý tàu</span>
                <span className={styles.overviewValue}>
                  {shipManagers.length > 0
                    ? shipManagers.map(m => displayEmployeeName(m)).join(', ')
                    : 'Chưa phân công'}
                </span>
                <div className={styles.overviewAction}>
                  {cruiseNeedsShipManager && canAssignCruiseStaff && (
                    <Button tone="text" size="compact" autoWidth onClick={() => setShipManagerModalOpen(true)}>
                      Phân công
                    </Button>
                  )}
                </div>
              </li>

              <li className={styles.overviewRow}>
                <span className={styles.overviewLabel}>Quản lý vận hành</span>
                <span className={`${styles.overviewValue} ${!readiness.hasOperationsManager ? styles.overviewWarn : ''}`}>
                  {leadership.hasOperationsManager
                    ? leadership.operationsManagers.map(m => displayEmployeeName(m)).join(', ')
                    : 'Chưa phân công'}
                </span>
                <div className={styles.overviewAction}>
                  {!readOnly && !leadership.hasOperationsManager && canAssignCruiseStaff && (
                    <Button tone="text" size="compact" autoWidth onClick={() => setModalTarget({ kind: 'ops-manager' })}>
                      Phân công
                    </Button>
                  )}
                </div>
              </li>

              <li className={styles.overviewRow}>
                <span className={styles.overviewLabel}>Nhân viên phục vụ</span>
                <span
                  className={`${styles.overviewValue} ${
                    readiness.servingReadiness === 'UNMET' || readiness.servingReadiness === 'UNKNOWN'
                      ? styles.overviewWarn
                      : ''
                  }`}
                >
                  {servingSummaryText}
                </span>
                <div className={styles.overviewAction}>
                  {readiness.servingReadiness !== 'NOT_APPLICABLE' && (
                    <Button tone="text" size="compact" autoWidth onClick={() => setActiveTab('assign')}>
                      Xem phân công
                    </Button>
                  )}
                </div>
              </li>

              <li className={styles.overviewRow}>
                <span className={styles.overviewLabel}>Khung giờ dịch vụ</span>
                <span
                  className={`${styles.overviewValue} ${
                    readiness.windowReadiness === 'UNMET' || readiness.windowReadiness === 'UNKNOWN'
                      ? styles.overviewWarn
                      : ''
                  }`}
                >
                  {windowSummaryText}
                </span>
                <div className={styles.overviewAction}>
                  {readiness.windowReadiness !== 'NOT_APPLICABLE' && (
                    <Button tone="text" size="compact" autoWidth onClick={() => setActiveTab('schedule')}>
                      Xem lịch
                    </Button>
                  )}
                </div>
              </li>

              <li className={styles.overviewRow}>
                <span className={styles.overviewLabel}>Hoạt động và tour bờ</span>
                <span
                  className={`${styles.overviewValue} ${
                    readiness.activityReadiness === 'UNMET' || readiness.activityReadiness === 'UNKNOWN'
                      ? styles.overviewWarn
                      : ''
                  }`}
                >
                  {activitySummaryText}
                </span>
                <div className={styles.overviewAction}>
                  {readiness.activityReadiness !== 'NOT_APPLICABLE' && (
                    <Button tone="text" size="compact" autoWidth onClick={() => setActiveTab('schedule')}>
                      Xem lịch
                    </Button>
                  )}
                </div>
              </li>
            </ul>
          </section>
        )}

        {/* VIEW 2: PHÂN CÔNG (Nhân sự quản lý compact list + Nhân viên phục vụ compact table) */}
        {activeTab === 'assign' && (
          <div className={styles.tabPanel}>
            {/* Nhân sự quản lý compact list */}
            <section className={styles.sectionBlock} aria-labelledby="hr-assign-mgmt-heading">
              <div className={styles.sectionHeader}>
                <h3 id="hr-assign-mgmt-heading" className={styles.sectionTitle}>Nhân sự quản lý</h3>
              </div>
              <ul className={styles.compactList}>
                <li className={styles.compactListRow}>
                  <span className={styles.compactListLabel}>Quản lý tàu</span>
                  <span className={styles.compactListValue}>
                    {shipManagers.length > 0
                      ? shipManagers.map(m => displayEmployeeName(m)).join(', ')
                      : <span className={styles.cellSecondary}>Chưa phân công</span>}
                  </span>
                  {cruiseNeedsShipManager && canAssignCruiseStaff && (
                    <Button
                      tone="secondary"
                      size="compact"
                      autoWidth
                      disabled={busy || stale}
                      onClick={() => setShipManagerModalOpen(true)}
                    >
                      Chọn người
                    </Button>
                  )}
                </li>

                <li className={styles.compactListRow}>
                  <span className={styles.compactListLabel}>Quản lý vận hành</span>
                  <span className={styles.compactListValue}>
                    {leadership.hasOperationsManager
                      ? leadership.operationsManagers.map(m => displayEmployeeName(m)).join(', ')
                      : <span className={styles.overviewWarn}>Chưa phân công</span>}
                  </span>
                  {!readOnly && canAssignCruiseStaff && (
                    <Button
                      tone={leadership.hasOperationsManager ? 'secondary' : 'primary'}
                      size="compact"
                      autoWidth
                      disabled={busy || stale}
                      onClick={() => setModalTarget({ kind: 'ops-manager' })}
                    >
                      {leadership.hasOperationsManager ? 'Thêm người' : 'Chọn người'}
                    </Button>
                  )}
                </li>

                {leadership.hasCaptain && (
                  <li className={styles.compactListRow}>
                    <span className={styles.compactListLabel}>Thuyền trưởng</span>
                    <span className={styles.compactListValue}>
                      {leadership.captains.map(m => displayEmployeeName(m)).join(', ')}
                    </span>
                  </li>
                )}
              </ul>
            </section>

            {/* Nhân viên phục vụ compact table */}
            <section className={styles.sectionBlock} aria-labelledby="hr-assign-serving-heading">
              <div className={styles.sectionHeader}>
                <h3 id="hr-assign-serving-heading" className={styles.sectionTitle}>Nhân viên phục vụ</h3>
                {unifiedServingRows.length > 0 && (
                  <div className={styles.filterGroup} role="group" aria-label="Lọc nhu cầu nhân viên phục vụ">
                    {unifiedServingRows.length > 5 && (
                      <input
                        aria-label="Tìm công việc hoặc khu vực"
                        type="search"
                        className={styles.inlineSearchInput}
                        placeholder="Tìm công việc…"
                        value={servingSearch}
                        onChange={event => {
                          setServingSearch(event.target.value)
                          setServingPage(1)
                        }}
                      />
                    )}
                    <Button
                      size="compact"
                      autoWidth
                      tone={servingFilter === 'ALL' ? 'primary' : 'secondary'}
                      onClick={() => {
                        setServingFilter('ALL')
                        setServingPage(1)
                      }}
                    >
                      Tất cả
                    </Button>
                    <Button
                      size="compact"
                      autoWidth
                      tone={servingFilter === 'MISSING' ? 'primary' : 'secondary'}
                      onClick={() => {
                        setServingFilter('MISSING')
                        setServingPage(1)
                      }}
                    >
                      Còn thiếu
                    </Button>
                    <Button
                      size="compact"
                      autoWidth
                      tone={servingFilter === 'MET' ? 'primary' : 'secondary'}
                      onClick={() => {
                        setServingFilter('MET')
                        setServingPage(1)
                      }}
                    >
                      Đã đủ
                    </Button>
                  </div>
                )}
              </div>

              {optionsError && !readOnly ? (
                <Notice tone="error" title="Chưa tải được danh sách ứng viên">
                  <p>{staffingError(optionsError)}</p>
                  <Button tone="secondary" size="compact" autoWidth onClick={onRetryOptions}>
                    Thử lại
                  </Button>
                </Notice>
              ) : null}

              {unifiedServingRows.length === 0 ? (
                <Empty title={readiness.unknownServiceDemand ? 'Chưa xác định định biên dịch vụ' : 'Không có nhu cầu nhân viên phục vụ'} />
              ) : filteredServingRows.length === 0 ? (
                <Empty title="Không có nhu cầu khớp bộ lọc">
                  <Button
                    tone="secondary"
                    size="compact"
                    autoWidth
                    onClick={() => {
                      setServingFilter('ALL')
                      setServingSearch('')
                      setServingPage(1)
                    }}
                  >
                    Xóa lọc
                  </Button>
                </Empty>
              ) : (
                <>
                  <DataTable
                    label="Bảng phân công nhân viên phục vụ"
                    headers={canAssignNeeds ? ['Công việc', 'Nhân sự', 'Thao tác'] : ['Công việc', 'Nhân sự']}
                  >
                    {pagedServingRows.map(row => {
                      const gap = Math.max(0, row.requiredCount - row.assignedUserIds.length)
                      return (
                        <tr key={row.key}>
                          <th scope="row">
                            <span className={styles.cellPrimary}>{row.name}</span>
                            <span className={styles.cellSecondary}>{row.areaName}</span>
                          </th>
                          <td>
                            <div style={{ display: 'grid', gap: '4px' }}>
                              <span
                                style={{
                                  fontVariantNumeric: 'tabular-nums',
                                  fontWeight: 600,
                                  color: gap > 0 ? 'var(--warn, #995700)' : 'var(--ui-ink, #0b2a4a)',
                                }}
                              >
                                {row.assignedUserIds.length}/{row.requiredCount} người
                              </span>
                              {row.assignedUserIds.length > 0 && (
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
                            </div>
                          </td>
                          {canAssignNeeds && (
                            <td style={{ whiteSpace: 'nowrap' }}>
                              {gap > 0 ? (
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
                                  Chọn người
                                </Button>
                              ) : (
                                <span className={styles.cellSecondary}>—</span>
                              )}
                            </td>
                          )}
                        </tr>
                      )
                    })}
                  </DataTable>

                  <HrPagination
                    page={safeServingPage}
                    pageSize={servingPageSize}
                    totalItems={filteredServingRows.length}
                    pageSizeOptions={TABLE_PAGE_OPTIONS}
                    itemLabel="nhu cầu"
                    ariaLabel="Phân trang nhu cầu nhân viên phục vụ"
                    onPageChange={setServingPage}
                    onPageSizeChange={size => {
                      setServingPageSize(size)
                      setServingPage(1)
                    }}
                  />
                </>
              )}
            </section>
          </div>
        )}

        {/* VIEW 3: LỊCH LÀM VIỆC (Day Timeline + List View) */}
        {activeTab === 'schedule' && (
          <HrStaffingSchedule
            details={details}
            workPlan={workPlan}
            workPlanLoading={workPlanLoading}
            workPlanError={workPlanError}
            onRetryWorkPlan={onRetryWorkPlan}
            canAssignNeeds={canAssignNeeds}
            disabled={disabled}
            optionsLoading={optionsLoading}
            shiftRemoveBusy={shiftRemoveBusy}
            staffName={staffName}
            onOpenServiceWindowModal={handleOpenServiceWindowModal}
            onRemoveServiceWindow={(windowId, userId) => void onAssignWindow(windowId, userId, false)}
            onOpenActivityShiftModal={handleOpenActivityShiftModal}
            onRemoveActivityShift={(kind, resourceId, userId) => void handleRemoveActivityShift(kind, resourceId, userId)}
          />
        )}
      </div>

      {/* 4. Compact Sticky Action Bar (ONLY when editable) */}
      {!readOnly && (
        <footer className={styles.actionBar} role="region" aria-label="Thao tác bàn giao phương án">
          <div className={styles.actionBarRow}>
            <div className={styles.actionBarStatus}>
              {isStalePlan ? (
                <span>
                  {returnDisabled && returnDisabledReason
                    ? returnDisabledReason
                    : 'Trả phương án về Quản lý tàu để cập nhật cấu hình.'}
                </span>
              ) : readiness.canSubmitToPlanner ? (
                <span>Các điều kiện kiểm tra hiện tại đã đáp ứng.</span>
              ) : (
                <>
                  <span>Còn {readiness.blockers.length} điều kiện chưa đáp ứng</span>
                  <Button
                    tone="text"
                    size="compact"
                    autoWidth
                    onClick={() => setShowBlockers(prev => !prev)}
                  >
                    {showBlockers ? 'Ẩn' : 'Xem chi tiết'}
                  </Button>
                </>
              )}
            </div>

            <div className={styles.actionBarButtons}>
              {isStalePlan ? (
                <Button
                  disabled={returnDisabled}
                  title={returnDisabled ? returnDisabledReason : undefined}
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
                    disabled={returnDisabled}
                    title={returnDisabled ? returnDisabledReason : undefined}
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
      )}

      {/* Modals */}
      {modalTarget && (
        <HrAssignmentModal
          title={
            modalTarget.kind === 'ops-manager'
              ? 'Chọn Quản lý vận hành'
              : 'Chọn nhân viên'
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

      {shiftModalTarget && (
        <HrShiftCandidateModal
          cruiseId={current.cruiseId}
          revision={current.revision}
          kind={shiftModalTarget.kind}
          resourceId={shiftModalTarget.resourceId}
          definitionId={shiftModalTarget.definitionId}
          shiftName={shiftModalTarget.shiftName}
          windowLabel={shiftModalTarget.windowLabel}
          missingCount={shiftModalTarget.missingCount}
          options={options}
          onClose={() => setShiftModalTarget(null)}
          onChanged={onChangedAll}
        />
      )}

      {shipManagerModalOpen && (
        <ShipManagerAssignmentModal
          cruise={{
            cruiseId: current.cruiseId,
            cruiseName: current.cruiseName,
            cruiseCode: current.cruiseCode,
          }}
          onClose={() => setShipManagerModalOpen(false)}
          onAssigned={() => {
            setShipManagerModalOpen(false)
            onChangedAll()
          }}
        />
      )}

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
