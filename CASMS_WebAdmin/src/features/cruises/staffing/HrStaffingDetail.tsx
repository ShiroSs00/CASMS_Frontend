import { useCallback, useMemo, useRef, useState } from 'react'
import { useReadQuery } from '@/shared/api'
import { Maximize2, Minimize2 } from 'lucide-react'
import { Badge, Button, DataTable, Empty, Field, Modal, Notice, Tabs } from '@/shared/ui'
import { EmployeeAvatar } from '@/shared/ui/EmployeeAvatar'
import { HrPagination } from '@/shared/ui/HrPagination'
import type { CruiseStaffAssignment, CruiseStaffOptions } from '../api/cruise-staff-api'
import { describeReturnImpact } from '../model/preparation-review-model'
import { displayEmployeeName, summarizeOperationalLeadership } from './employee-identity'
import {
  analyzeHrDetailReadiness,
  buildHrActivityRows,
  describeTrackingRow,
  formatHrDateTime,
  type HrActivityAssignmentRow,
  type HrDetailTabKey,
  type HrSyncState,
} from './hr-staffing-model'
import { HrAssignmentModal, type HrCandidateItem } from './HrAssignmentModal'
import { HrShiftCandidateModal } from './HrShiftCandidateModal'
import { HrStaffingSchedule, type HrScheduleItem } from './HrStaffingSchedule'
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
  | { kind: 'captain' }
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
  cruiseStaffList,
  readOnly,
  detailExpanded = false,
  onToggleExpand,
  syncState = { kind: 'ready' },
  onRetrySync,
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
  canRemoveCruiseStaff = false,
  disabled,
  returnDisabled,
  returnDisabledReason,
  returnRetryable = false,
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
  onAssignCaptain,
  onRemoveCaptain,
  onSubmitToPlanner,
  onReturnToShip,
  onReloadStale,
}: {
  details: ReviewDetails
  cruiseStaffList?: readonly CruiseStaffAssignment[] | null
  readOnly: boolean
  detailExpanded?: boolean
  onToggleExpand?: () => void
  syncState?: HrSyncState
  onRetrySync?: () => void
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
  canRemoveCruiseStaff?: boolean
  disabled: boolean
  returnDisabled: boolean
  returnDisabledReason?: string
  returnRetryable?: boolean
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
  onAssignCaptain: (userId: string) => Promise<void>
  onRemoveCaptain?: (assignmentId: string, userId: string, reason?: string) => Promise<void>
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
  const activeCaptains = useMemo(() => {
    if (cruiseStaffList) {
      return cruiseStaffList
        .filter(member => member.roleInCruise === 'CAPTAIN' && member.status === 'ACTIVE')
        .map(member => ({
          assignmentId: member.cruiseStaffId as string | undefined,
          userId: member.userId,
          fullName: member.fullName,
          username: member.username,
        }))
    }
    return leadership.captains.map(member => ({
      assignmentId: undefined as string | undefined,
      userId: member.userId,
      fullName: member.fullName,
      username: member.username,
    }))
  }, [cruiseStaffList, leadership.captains])

  const [activeTab, setActiveTab] = useState<HrDetailTabKey>('overview')
  const [servingFilter, setServingFilter] = useState<'ALL' | 'MISSING' | 'MET'>('ALL')
  const [servingSearch, setServingSearch] = useState('')
  const [servingPage, setServingPage] = useState(1)
  const [servingPageSize, setServingPageSize] = useState<number>(10)

  const [activityKindFilter, setActivityKindFilter] = useState<'ALL' | 'ONBOARD' | 'SHORE'>('ALL')
  const [activityCoverageFilter, setActivityCoverageFilter] = useState<'ALL' | 'UNMET' | 'MET' | 'UNKNOWN'>('ALL')
  const [activitySearch, setActivitySearch] = useState('')
  const [activityPage, setActivityPage] = useState(1)
  const [activityPageSize, setActivityPageSize] = useState<number>(10)

  const [modalTarget, setModalTarget] = useState<ActiveModalTarget | null>(null)
  const [shiftModalTarget, setShiftModalTarget] = useState<ShiftModalTarget | null>(null)
  const [removeCaptainTarget, setRemoveCaptainTarget] = useState<{
    assignmentId: string
    userId: string
    name: string
  } | null>(null)
  const [removeCaptainReason, setRemoveCaptainReason] = useState('')
  const [removeCaptainError, setRemoveCaptainError] = useState('')
  const [removeCaptainBusy, setRemoveCaptainBusy] = useState(false)
  const [showBlockers, setShowBlockers] = useState(false)
  const [returnModalOpen, setReturnModalOpen] = useState(false)
  const [returnReason, setReturnReason] = useState('')
  const [returnError, setReturnError] = useState('')
  const [returnBusy, setReturnBusy] = useState(false)
  const [shiftRemoveBusy, setShiftRemoveBusy] = useState(false)
  const [shiftRemoveError, setShiftRemoveError] = useState('')
  const shiftRemoveLock = useRef(false)
  const returnLock = useRef(false)
  const removeCaptainLock = useRef(false)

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

  // Activity & Shore Excursion rows (shared occurrence-preserving derived model)
  const activityRows = useMemo(
    () => buildHrActivityRows(details, workPlan),
    [details, workPlan],
  )
  const hasUnknownActivityCoverage = useMemo(
    () => activityRows.some(row => row.coverageState === 'UNKNOWN'),
    [activityRows],
  )
  const normalizedActivitySearch = activitySearch.trim().toLocaleLowerCase('vi')
  const filteredActivityRows = useMemo(
    () =>
      activityRows.filter(row => {
        if (activityKindFilter !== 'ALL' && row.kind !== activityKindFilter) return false
        if (activityCoverageFilter !== 'ALL' && row.coverageState !== activityCoverageFilter) return false
        if (!normalizedActivitySearch) return true
        return row.name.toLocaleLowerCase('vi').includes(normalizedActivitySearch)
      }),
    [activityRows, activityKindFilter, activityCoverageFilter, normalizedActivitySearch],
  )
  const activityTotalPages = Math.max(1, Math.ceil(filteredActivityRows.length / activityPageSize))
  const safeActivityPage = Math.min(activityPage, activityTotalPages)
  const pagedActivityRows = filteredActivityRows.slice(
    (safeActivityPage - 1) * activityPageSize,
    safeActivityPage * activityPageSize,
  )

  const serviceTargetId = modalTarget?.kind === 'service' ? modalTarget.serviceId
    : modalTarget?.kind === 'window' ? workPlan?.windows.find(window => window.windowId === modalTarget.windowId && window.kind === 'SERVICE')?.resourceId : undefined
  const serviceTargetActive = Boolean(serviceTargetId && !readOnly && !disabled)
  const serviceCandidates = useReadQuery(`hr-service-candidates:${current.cruiseId}:${current.id}:${current.revision}:${serviceTargetId}:${serviceTargetActive}`,
    useCallback(signal => serviceTargetActive && serviceTargetId
      ? staffingApi.candidates(current.cruiseId, 'SERVICE', serviceTargetId, signal)
      : Promise.resolve(null), [current.cruiseId, serviceTargetActive, serviceTargetId]))
  const modalCandidates = useMemo<HrCandidateItem[]>(() => {
    if (!modalTarget || !options?.users) return []
    if (modalTarget.kind === 'captain') {
      const existingCaptainIds = new Set(activeCaptains.map(m => m.userId))
      return options.users
        .filter(u => u.allowedRoles.includes('CAPTAIN') && !existingCaptainIds.has(u.userId))
        .map(u => ({ userId: u.userId, username: u.username, fullName: u.fullName }))
    }
    if (modalTarget.kind === 'ops-manager') {
      const existingOpsIds = new Set(leadership.operationsManagers.map(m => m.userId))
      return options.users
        .filter(u => u.allowedRoles.includes('OPERATIONS_MANAGER') && !existingOpsIds.has(u.userId))
        .map(u => ({ userId: u.userId, username: u.username, fullName: u.fullName }))
    }
    if (modalTarget.kind === 'service') {
      if (serviceCandidates.stale || !serviceCandidates.data) return []
      const available = new Set(serviceCandidates.data.filter(item => item.status === 'AVAILABLE').map(item => item.userId))
      const assignedSet = new Set(modalTarget.assignedIds)
      return options.users
        .filter(
          u =>
            available.has(u.userId) && u.allowedRoles.includes('ONBOARD_STAFF') &&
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
    if (serviceCandidates.stale || !serviceCandidates.data) return []
    const allowed = new Set(serviceCandidates.data.filter(item => item.status === 'AVAILABLE' || item.status === 'ALREADY_ASSIGNED').map(item => item.userId))
    const assignedSet = new Set(modalTarget.assignedIds)
    return options.users
      .filter(u => allowed.has(u.userId) && u.allowedRoles.includes('ONBOARD_STAFF') && !assignedSet.has(u.userId))
      .map(u => ({ userId: u.userId, username: u.username, fullName: u.fullName }))
  }, [modalTarget, options, activeCaptains, leadership.operationsManagers, areaNeedStaffIds, usedStaffAcrossPlan, details.staff, serviceCandidates.data, serviceCandidates.stale])

  async function handleConfirmRemoveCaptain() {
    if (!removeCaptainTarget || !onRemoveCaptain || removeCaptainLock.current || removeCaptainBusy || disabled) return
    removeCaptainLock.current = true
    setRemoveCaptainBusy(true)
    setRemoveCaptainError('')
    try {
      await onRemoveCaptain(
        removeCaptainTarget.assignmentId,
        removeCaptainTarget.userId,
        removeCaptainReason.trim() || undefined,
      )
      setRemoveCaptainTarget(null)
      setRemoveCaptainReason('')
    } catch (cause) {
      setRemoveCaptainError(cause instanceof Error ? cause.message : staffingError(cause))
    } finally {
      removeCaptainLock.current = false
      setRemoveCaptainBusy(false)
    }
  }

  async function handleConfirmReturn() {
    const trimmed = returnReason.trim()
    if (!trimmed) {
      setReturnError('Vui lòng nhập lý do trả phương án.')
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
    if (shiftRemoveLock.current || disabled || !canAssignNeeds) return
    shiftRemoveLock.current = true
    setShiftRemoveBusy(true)
    setShiftRemoveError('')
    try {
      await staffingApi.unassignShift(current.cruiseId, userId, kind, resourceId)
      const latest = await staffingApi.workPlan(current.cruiseId, new AbortController().signal)
      if (!latest.windows.some(window => window.kind === kind && window.resourceId === resourceId && !window.userIds.includes(userId))) {
        setShiftRemoveError('Chưa đối chiếu được kết quả gỡ ca.')
      }
      onChangedAll()
    } catch (cause) {
      setShiftRemoveError(staffingError(cause))
      onChangedAll()
    } finally {
      shiftRemoveLock.current = false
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

  function handleOpenActivityRowModal(row: HrActivityAssignmentRow) {
    if (!row.resourceId || !row.definitionId) return
    const gap = row.requiredCount !== null ? Math.max(0, row.requiredCount - row.assignedIds.length) : 1
    setShiftModalTarget({
      kind: row.kind,
      resourceId: row.resourceId,
      definitionId: row.definitionId,
      shiftName: row.name,
      windowLabel: row.fullDateTimeLabel,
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
    if (readiness.progress.totalSlotsGap > 0) list.push(`Thiếu ${readiness.progress.totalSlotsGap} lượt định biên dịch vụ`)
    if (readiness.windowReadiness === 'UNMET') {
      list.push(
        readiness.totalWindowsCount > 0
          ? `Ca dịch vụ: ${readiness.coveredWindowsCount}/${readiness.totalWindowsCount} đáp ứng`
          : 'Còn ca dịch vụ chưa đủ nhân viên',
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

  // Phase 3: Distinct coverage metrics with explicit units
  const servingSummaryText =
    readiness.servingReadiness === 'NOT_APPLICABLE'
      ? 'Không áp dụng'
      : readiness.servingReadiness === 'UNKNOWN'
        ? 'Chưa xác định'
        : `${readiness.progress.totalSlotsAssigned}/${readiness.progress.totalSlotsRequired} lượt phân công`

  const windowSummaryText =
    readiness.windowReadiness === 'NOT_APPLICABLE'
      ? 'Không áp dụng'
      : readiness.windowReadiness === 'UNKNOWN'
        ? 'Chưa xác định'
        : `${readiness.coveredWindowsCount}/${readiness.totalWindowsCount} ca đáp ứng`

  const activitySummaryText =
    readiness.activityReadiness === 'NOT_APPLICABLE'
      ? 'Không áp dụng'
      : readiness.activityReadiness === 'UNKNOWN'
        ? 'Chưa xác định'
        : `${readiness.coveredActivitiesCount}/${readiness.activityCount} ca đáp ứng`

  const shiftModalBlockedReason = isStalePlan
    ? 'Cần cập nhật phương án tàu trước khi tiếp tục phân công.'
    : !canAssignNeeds
      ? 'Phương án hiện không ở bước cho phép phân công.'
      : syncState.kind === 'revision_conflict'
        ? syncState.message
        : syncState.kind === 'refresh_failed'
          ? 'Không thể cập nhật dữ liệu phương án. Hãy thử tải lại.'
          : undefined

  return (
    <div className={styles.detailWorkspace}>
      {/* 1. Header — real workflow status, subtle background refresh indicator */}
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
                      ? 'neutral'
                      : tracking.recordStatusTone
                }
              />
            </div>
            {syncState.kind === 'background_refreshing' && (
              <span className={styles.syncIndicator} role="status">
                Đang cập nhật…
              </span>
            )}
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
              aria-label={detailExpanded ? 'Thu gọn chi tiết và hiện danh sách chuyến' : 'Mở rộng vùng chi tiết'}
              title={detailExpanded ? 'Hiện danh sách chuyến' : 'Mở rộng chi tiết'}
              onClick={onToggleExpand}
            >
              {detailExpanded ? <Minimize2 size={15} aria-hidden="true" /> : <Maximize2 size={15} aria-hidden="true" />}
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
      {syncState.kind === 'permission_denied' || syncState.kind === 'not_found' ? (
        <Notice tone="warning" title="Không còn quyền thao tác trên phương án">
          {syncState.message}
        </Notice>
      ) : syncState.kind === 'revision_conflict' || stale ? (
        <Notice tone="warning" title="Dữ liệu phương án vừa được cập nhật">
          <p>Phiên bản phương án đã thay đổi. Tải lại dữ liệu mới nhất trước khi tiếp tục.</p>
          <div className={styles.alertActions}>
            <Button tone="secondary" size="compact" autoWidth onClick={onReloadStale}>
              Tải lại phiên bản mới
            </Button>
          </div>
        </Notice>
      ) : syncState.kind === 'refresh_failed' ? (
        <Notice tone="error" title="Không thể cập nhật dữ liệu phương án">
          <p>{syncState.message}</p>
          {onRetrySync && (
            <div className={styles.alertActions}>
              <Button tone="secondary" size="compact" autoWidth onClick={onRetrySync}>
                Thử lại
              </Button>
            </div>
          )}
        </Notice>
      ) : isStalePlan ? (
        <Notice tone="warning" title="Phương án tàu đã thay đổi">
          Cần Quản lý tàu cập nhật trước khi tiếp tục phân công.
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
      >
        {/* VIEW 1: TỔNG QUAN */}
        {activeTab === 'overview' && (
          <section className={styles.sectionBlock} aria-label="Tổng quan tình trạng nhân sự chuyến">
            <ul className={styles.overviewList}>
              <li className={styles.overviewRow}>
                <span className={styles.overviewLabel}>Thuyền trưởng</span>
                <span className={styles.overviewValue}>
                  {activeCaptains.length > 0 ? (
                    <span className={styles.inlinePeople}>
                      {activeCaptains.map(m => {
                        const display = displayEmployeeName(m)
                        return (
                          <span key={m.assignmentId ?? m.userId} className={styles.inlinePerson}>
                            <EmployeeAvatar name={display} userId={m.userId} size="xs" />
                            <span>{display}</span>
                          </span>
                        )
                      })}
                    </span>
                  ) : (
                    <span className={styles.cellSecondary}>Chưa phân công</span>
                  )}
                </span>
                <div className={styles.overviewAction}>
                  {!readOnly && canAssignCruiseStaff && activeCaptains.length === 0 && (
                    <Button
                      tone="text"
                      size="compact"
                      autoWidth
                      disabled={disabled || optionsLoading}
                      onClick={() => setModalTarget({ kind: 'captain' })}
                    >
                      Phân công
                    </Button>
                  )}
                </div>
              </li>

              <li className={styles.overviewRow}>
                <span className={styles.overviewLabel}>Quản lý vận hành</span>
                <span className={`${styles.overviewValue} ${!readiness.hasOperationsManager ? styles.overviewWarn : ''}`}>
                  {leadership.hasOperationsManager ? (
                    <span className={styles.inlinePeople}>
                      {leadership.operationsManagers.map(m => {
                        const display = displayEmployeeName(m)
                        return (
                          <span key={m.userId} className={styles.inlinePerson}>
                            <EmployeeAvatar name={display} userId={m.userId} size="xs" />
                            <span>{display}</span>
                          </span>
                        )
                      })}
                    </span>
                  ) : (
                    'Chưa phân công'
                  )}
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
                <span className={styles.overviewLabel}>Định biên dịch vụ</span>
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
                <span className={styles.overviewLabel}>Ca dịch vụ</span>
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
                    <Button tone="text" size="compact" autoWidth onClick={() => setActiveTab('assign')}>
                      Xem phân công
                    </Button>
                  )}
                </div>
              </li>
            </ul>
          </section>
        )}

        {/* VIEW 2: PHÂN CÔNG (1. Nhân sự điều hành chuyến, 2. Nhân viên phục vụ, 3. Hoạt động và tour bờ) */}
        {activeTab === 'assign' && (
          <div className={styles.tabPanel}>
            {/* Group 1: Nhân sự điều hành chuyến */}
            <section className={styles.sectionBlock} aria-labelledby="hr-assign-mgmt-heading">
              <div className={styles.sectionHeader}>
                <h3 id="hr-assign-mgmt-heading" className={styles.sectionTitle}>Nhân sự điều hành chuyến</h3>
              </div>
              <ul className={styles.compactList}>
                <li className={styles.compactListRow}>
                  <span className={styles.compactListLabel}>Thuyền trưởng</span>
                  <span className={styles.compactListValue}>
                    {activeCaptains.length > 0 ? (
                      <span className={styles.inlinePeople}>
                        {activeCaptains.map(m => {
                          const display = displayEmployeeName(m)
                          const canRemoveThis = Boolean(
                            !readOnly && canRemoveCruiseStaff && onRemoveCaptain && m.assignmentId,
                          )
                          return (
                            <span key={m.assignmentId ?? m.userId} className={styles.inlinePerson}>
                              <EmployeeAvatar name={display} userId={m.userId} size="sm" />
                              <span>{display}</span>
                              {canRemoveThis && (
                                <button
                                  type="button"
                                  className={styles.chipRemoveBtn}
                                  disabled={disabled || removeCaptainBusy}
                                  aria-label={`Gỡ Thuyền trưởng ${display}`}
                                  onClick={() => {
                                    setRemoveCaptainError('')
                                    setRemoveCaptainReason('')
                                    setRemoveCaptainTarget({
                                      assignmentId: m.assignmentId!,
                                      userId: m.userId,
                                      name: display,
                                    })
                                  }}
                                >
                                  Gỡ
                                </button>
                              )}
                            </span>
                          )
                        })}
                      </span>
                    ) : (
                      <span className={styles.cellSecondary}>Chưa phân công</span>
                    )}
                  </span>
                  {!readOnly && canAssignCruiseStaff && (
                    <Button
                      tone="secondary"
                      size="compact"
                      autoWidth
                      disabled={disabled || optionsLoading}
                      onClick={() => setModalTarget({ kind: 'captain' })}
                    >
                      {activeCaptains.length > 0 ? 'Thêm người' : 'Chọn người'}
                    </Button>
                  )}
                </li>

                <li className={styles.compactListRow}>
                  <span className={styles.compactListLabel}>Quản lý vận hành</span>
                  <span className={styles.compactListValue}>
                    {leadership.hasOperationsManager ? (
                      <span className={styles.inlinePeople}>
                        {leadership.operationsManagers.map(m => {
                          const display = displayEmployeeName(m)
                          return (
                            <span key={m.userId} className={styles.inlinePerson}>
                              <EmployeeAvatar name={display} userId={m.userId} size="sm" />
                              <span>{display}</span>
                            </span>
                          )
                        })}
                      </span>
                    ) : (
                      <span className={styles.overviewWarn}>Chưa phân công</span>
                    )}
                  </span>
                  {!readOnly && canAssignCruiseStaff && (
                    <Button
                      tone={leadership.hasOperationsManager ? 'secondary' : 'primary'}
                      size="compact"
                      autoWidth
                      disabled={disabled || optionsLoading}
                      onClick={() => setModalTarget({ kind: 'ops-manager' })}
                    >
                      {leadership.hasOperationsManager ? 'Thêm người' : 'Chọn người'}
                    </Button>
                  )}
                </li>
              </ul>
            </section>

            {/* Group 2: Nhân viên phục vụ dịch vụ và khu vực */}
            <section className={styles.sectionBlock} aria-labelledby="hr-assign-serving-heading">
              <div className={styles.sectionHeader}>
                <div className={styles.sectionTitleGroup}>
                  <h3 id="hr-assign-serving-heading" className={styles.sectionTitle}>Nhân viên phục vụ</h3>
                  {readiness.windowReadiness === 'UNMET' && readiness.servingReadiness === 'MET' && (
                    <Button tone="text" size="compact" autoWidth onClick={() => setActiveTab('schedule')}>
                      Còn ca dịch vụ thiếu người · Xem lịch
                    </Button>
                  )}
                </div>
                {unifiedServingRows.length > 0 && (
                  <div className={styles.filterGroup}>
                    {unifiedServingRows.length > 5 && (
                      <input
                        aria-label="Tìm công việc phục vụ"
                        type="search"
                        className={styles.inlineSearchInput}
                        placeholder="Tìm công việc"
                        value={servingSearch}
                        onChange={event => {
                          setServingSearch(event.target.value)
                          setServingPage(1)
                        }}
                      />
                    )}
                    <div className={styles.segmentedControl} role="group" aria-label="Mức độ đáp ứng định biên dịch vụ">
                      {([
                        ['ALL', 'Tất cả'],
                        ['MISSING', 'Còn thiếu'],
                        ['MET', 'Đã đủ'],
                      ] as const).map(([key, label]) => (
                        <button
                          key={key}
                          type="button"
                          className={`${styles.segmentBtn} ${servingFilter === key ? styles.segmentBtnActive : ''}`}
                          aria-pressed={servingFilter === key}
                          onClick={() => {
                            setServingFilter(key)
                            setServingPage(1)
                          }}
                        >
                          {label}
                        </button>
                      ))}
                    </div>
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
                    headers={!readOnly ? ['Công việc', 'Định biên', 'Thao tác'] : ['Công việc', 'Định biên']}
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
                            <div className={styles.staffCellStack}>
                              <span
                                className={`${styles.countRatio} ${gap > 0 ? styles.overviewWarn : ''}`}
                              >
                                {row.assignedUserIds.length}/{row.requiredCount} người
                              </span>
                              {row.assignedUserIds.length > 0 && (
                                <div className={styles.staffChips}>
                                  {row.assignedUserIds.map(uid => {
                                    const label = staffName(uid)
                                    return (
                                      <span
                                        key={uid}
                                        className={`${styles.staffChip} ${isStalePlan ? styles.staffChipStale : ''}`}
                                      >
                                        <EmployeeAvatar name={label} userId={uid} size="xs" />
                                        <span>{label}</span>
                                        {canAssignNeeds && (
                                          <button
                                            type="button"
                                            className={styles.chipRemoveBtn}
                                            disabled={disabled}
                                            aria-label={`Gỡ ${label} khỏi ${row.name}`}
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
                                    )
                                  })}
                                </div>
                              )}
                            </div>
                          </td>
                          {!readOnly && (
                            <td style={{ whiteSpace: 'nowrap' }}>
                              {canAssignNeeds && gap > 0 ? (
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
                                  Phân công
                                </Button>
                              ) : (
                                <span
                                  className={styles.cellSecondary}
                                  title={isStalePlan ? 'Cần cập nhật phương án tàu trước khi tiếp tục phân công.' : undefined}
                                >
                                  —
                                </span>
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

            {/* Group 3: Hoạt động và tour bờ */}
            <section className={styles.sectionBlock} aria-labelledby="hr-assign-activities-heading">
              <div className={styles.sectionHeader}>
                <h3 id="hr-assign-activities-heading" className={styles.sectionTitle}>Hoạt động và tour bờ</h3>
                {activityRows.length > 0 && (
                  <div className={styles.filterGroup}>
                    {activityRows.length > 5 && (
                      <input
                        aria-label="Tìm hoạt động hoặc tour bờ"
                        type="search"
                        className={styles.inlineSearchInput}
                        placeholder="Tìm công việc"
                        value={activitySearch}
                        onChange={event => {
                          setActivitySearch(event.target.value)
                          setActivityPage(1)
                        }}
                      />
                    )}
                    <select
                      aria-label="Loại công việc"
                      className={styles.inlineSelect}
                      value={activityKindFilter}
                      onChange={event => {
                        setActivityKindFilter(event.target.value as 'ALL' | 'ONBOARD' | 'SHORE')
                        setActivityPage(1)
                      }}
                    >
                      <option value="ALL">Tất cả loại</option>
                      <option value="ONBOARD">Hoạt động trên tàu</option>
                      <option value="SHORE">Tour tham quan trên bờ</option>
                    </select>
                    <div className={styles.segmentedControl} role="group" aria-label="Mức độ đáp ứng hoạt động và tour bờ">
                      {([
                        ['ALL', 'Tất cả'],
                        ['UNMET', 'Còn thiếu'],
                        ['MET', 'Đã đủ'],
                        ...(hasUnknownActivityCoverage ? ([['UNKNOWN', 'Chưa xác định']] as const) : []),
                      ] as const).map(([key, label]) => (
                        <button
                          key={key}
                          type="button"
                          className={`${styles.segmentBtn} ${activityCoverageFilter === key ? styles.segmentBtnActive : ''}`}
                          aria-pressed={activityCoverageFilter === key}
                          onClick={() => {
                            setActivityCoverageFilter(key)
                            setActivityPage(1)
                          }}
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              {workPlanError ? (
                <Notice tone="error" title="Chưa tải được lịch hoạt động và tour bờ">
                  <p>{staffingError(workPlanError)}</p>
                  <Button tone="secondary" size="compact" autoWidth onClick={onRetryWorkPlan}>
                    Thử lại
                  </Button>
                </Notice>
              ) : activityRows.length === 0 ? (
                <Empty title="Không có hoạt động hoặc tour bờ cho chuyến này" />
              ) : filteredActivityRows.length === 0 ? (
                <Empty title="Không có hoạt động khớp bộ lọc">
                  <Button
                    tone="secondary"
                    size="compact"
                    autoWidth
                    onClick={() => {
                      setActivityKindFilter('ALL')
                      setActivityCoverageFilter('ALL')
                      setActivitySearch('')
                      setActivityPage(1)
                    }}
                  >
                    Xóa lọc
                  </Button>
                </Empty>
              ) : (
                <>
                  <DataTable
                    label="Bảng phân công hoạt động và tour bờ"
                    headers={!readOnly ? ['Hoạt động', 'Thời gian', 'Nhân sự', 'Thao tác'] : ['Hoạt động', 'Thời gian', 'Nhân sự']}
                  >
                    {pagedActivityRows.map(row => {
                      const canAssignRow = Boolean(canAssignNeeds && row.resourceId && row.definitionId)
                      return (
                        <tr key={row.key}>
                          <th scope="row">
                            <span className={styles.cellPrimary}>{row.name}</span>
                            <span className={styles.cellSecondary}>
                              {row.kind === 'SHORE' ? 'Tour tham quan trên bờ' : 'Hoạt động trên tàu'}
                            </span>
                          </th>
                          <td style={{ whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' }}>
                            <span className={styles.cellSecondary}>{row.fullDateTimeLabel}</span>
                          </td>
                          <td>
                            <div className={styles.staffCellStack}>
                              <span
                                className={`${styles.countRatio} ${
                                  row.coverageState === 'UNMET' || row.coverageState === 'UNKNOWN'
                                    ? styles.overviewWarn
                                    : ''
                                }`}
                              >
                                {row.requiredCount !== null
                                  ? `${row.assignedIds.length}/${row.requiredCount} người`
                                  : 'Chưa xác định'}
                              </span>
                              {row.assignedIds.length > 0 && (
                                <div className={styles.staffChips}>
                                  {row.assignedIds.map(uid => {
                                    const label = row.staffNames.get(uid) || staffName(uid)
                                    return (
                                      <span
                                        key={uid}
                                        className={`${styles.staffChip} ${isStalePlan ? styles.staffChipStale : ''}`}
                                      >
                                        <EmployeeAvatar name={label} userId={uid} size="xs" />
                                        <span>{label}</span>
                                        {canAssignNeeds && row.resourceId && (
                                          <button
                                            type="button"
                                            className={styles.chipRemoveBtn}
                                            disabled={disabled || shiftRemoveBusy}
                                            aria-label={`Gỡ ${label} khỏi ${row.name}`}
                                            onClick={() => void handleRemoveActivityShift(row.kind, row.resourceId!, uid)}
                                          >
                                            Gỡ
                                          </button>
                                        )}
                                      </span>
                                    )
                                  })}
                                </div>
                              )}
                            </div>
                          </td>
                          {!readOnly && (
                            <td style={{ whiteSpace: 'nowrap' }}>
                              {canAssignRow ? (
                                <Button
                                  tone="secondary"
                                  size="compact"
                                  autoWidth
                                  disabled={disabled}
                                  onClick={() => handleOpenActivityRowModal(row)}
                                >
                                  Phân công
                                </Button>
                              ) : (
                                <span
                                  className={styles.cellSecondary}
                                  title={isStalePlan ? 'Cần cập nhật phương án tàu trước khi tiếp tục phân công.' : undefined}
                                >
                                  —
                                </span>
                              )}
                            </td>
                          )}
                        </tr>
                      )
                    })}
                  </DataTable>

                  <HrPagination
                    page={safeActivityPage}
                    pageSize={activityPageSize}
                    totalItems={filteredActivityRows.length}
                    pageSizeOptions={TABLE_PAGE_OPTIONS}
                    itemLabel="hoạt động"
                    ariaLabel="Phân trang hoạt động và tour bờ"
                    onPageChange={setActivityPage}
                    onPageSizeChange={size => {
                      setActivityPageSize(size)
                      setActivityPage(1)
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
            isStalePlan={isStalePlan}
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
                returnDisabled && returnDisabledReason ? (
                  <>
                    <span>{returnDisabledReason}</span>
                    {returnRetryable && onRetrySync && (
                      <Button tone="text" size="compact" autoWidth onClick={onRetrySync}>
                        Thử lại
                      </Button>
                    )}
                  </>
                ) : null
              ) : returnDisabled && returnDisabledReason && syncState.kind !== 'ready' ? (
                <>
                  <span>{returnDisabledReason}</span>
                  {returnRetryable && onRetrySync && (
                    <Button tone="text" size="compact" autoWidth onClick={onRetrySync}>
                      Thử lại
                    </Button>
                  )}
                </>
              ) : readiness.canSubmitToPlanner ? (
                <span>Đủ điều kiện gửi Quản lý lịch trình.</span>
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
            modalTarget.kind === 'captain'
              ? 'Phân công Thuyền trưởng'
              : modalTarget.kind === 'ops-manager'
                ? 'Chọn Quản lý vận hành'
                : 'Chọn nhân viên'
          }
          taskName={
            modalTarget.kind === 'captain' || modalTarget.kind === 'ops-manager'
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
          missingCount={
            modalTarget.kind !== 'captain' && modalTarget.kind !== 'ops-manager'
              ? modalTarget.missingCount
              : undefined
          }
          candidates={modalCandidates}
          loading={optionsLoading || Boolean(serviceTargetId && serviceTargetActive && (serviceCandidates.loading || serviceCandidates.refreshing))}
          loadError={optionsError || serviceCandidates.error ? staffingError(optionsError ?? serviceCandidates.error)
            : disabled ? 'Đang khóa phân công cho đến khi xác minh được phương án hiện hành.'
            : modalTarget.kind === 'window' && !serviceTargetId ? 'Lịch làm việc chưa cung cấp dịch vụ cho khung giờ này.' : undefined}
          onRetryLoad={() => { onRetryOptions(); if (serviceTargetId) serviceCandidates.retry() }}
          emptyTitle={
            modalTarget.kind === 'captain'
              ? 'Không có nhân sự phù hợp để phân công.'
              : modalTarget.kind === 'ops-manager'
                ? 'Chưa có Quản lý vận hành phù hợp'
                : 'Chưa có nhân viên phục vụ phù hợp'
          }
          emptyDescription={modalTarget.kind === 'captain' ? '' : undefined}
          onClose={() => setModalTarget(null)}
          onConfirm={async userId => {
            if (disabled || readOnly || optionsLoading || optionsError) throw new Error('Cần tải lại phương án và danh sách ứng viên trước khi xác nhận.')
            if (modalTarget.kind === 'captain') {
              await onAssignCaptain(userId)
            } else if (modalTarget.kind === 'ops-manager') {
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
          requestId={current.id}
          revision={current.revision}
          kind={shiftModalTarget.kind}
          resourceId={shiftModalTarget.resourceId}
          definitionId={shiftModalTarget.definitionId}
          shiftName={shiftModalTarget.shiftName}
          windowLabel={shiftModalTarget.windowLabel}
          missingCount={shiftModalTarget.missingCount}
          options={options}
          canMutate={canAssignNeeds && !disabled}
          mutationBlockedReason={shiftModalBlockedReason}
          onClose={() => setShiftModalTarget(null)}
          onChanged={onChangedAll}
        />
      )}

      {removeCaptainTarget && (
        <Modal
          title="Gỡ phân công Thuyền trưởng"
          busy={removeCaptainBusy}
          protectChanges={Boolean(removeCaptainReason.trim())}
          onClose={() => {
            if (!removeCaptainBusy) setRemoveCaptainTarget(null)
          }}
          footer={
            <>
              <Button
                tone="secondary"
                disabled={removeCaptainBusy}
                data-overlay-dismiss
                onClick={() => setRemoveCaptainTarget(null)}
              >
                Hủy
              </Button>
              <Button
                tone="danger"
                busy={removeCaptainBusy}
                disabled={removeCaptainBusy || disabled}
                onClick={() => void handleConfirmRemoveCaptain()}
              >
                {removeCaptainBusy ? 'Đang gỡ…' : 'Xác nhận gỡ'}
              </Button>
            </>
          }
        >
          <div className={styles.modalBody}>
            <p>
              Gỡ <strong>{removeCaptainTarget.name}</strong> khỏi vị trí Thuyền trưởng của chuyến{' '}
              <strong>{current.cruiseName}</strong> ({current.cruiseCode}). Lịch sử phân công sẽ được giữ lại.
            </p>
            {removeCaptainError && (
              <Notice tone="error" title="Chưa thể gỡ phân công" role="alert">
                {removeCaptainError}
              </Notice>
            )}
            <Field htmlFor="hr-remove-captain-reason" label="Lý do gỡ (không bắt buộc)">
              <textarea
                id="hr-remove-captain-reason"
                className={styles.compactTextarea}
                rows={2}
                placeholder="Ghi chú lý do thay đổi…"
                disabled={removeCaptainBusy}
                value={removeCaptainReason}
                onChange={event => {
                  setRemoveCaptainReason(event.target.value)
                  if (removeCaptainError) setRemoveCaptainError('')
                }}
              />
            </Field>
          </div>
        </Modal>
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
                disabled={returnBusy || returnDisabled || !returnReason.trim()}
                onClick={() => void handleConfirmReturn()}
              >
                {returnBusy ? 'Đang gửi…' : 'Xác nhận trả về'}
              </Button>
            </>
          }
        >
          <div className={styles.modalBody}>
            {resetSummary && <p className={styles.returnImpactNote}>{resetSummary}</p>}
            {returnError && (
              <Notice tone="error" title="Chưa thể trả phương án" role="alert">
                {returnError}
              </Notice>
            )}
            <Field htmlFor="hr-return-ship-reason" label="Lý do trả phương án *">
              <textarea
                id="hr-return-ship-reason"
                className={styles.compactTextarea}
                rows={3}
                required
                placeholder="Nội dung cần cập nhật…"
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
