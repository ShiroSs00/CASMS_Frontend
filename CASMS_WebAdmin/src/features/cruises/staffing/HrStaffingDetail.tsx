import { useMemo, useRef, useState } from 'react'
import { Badge, Button, DataTable, Empty, Field, Loading, Modal, Notice, Tabs } from '@/shared/ui'
import { HrPagination } from '@/shared/ui/HrPagination'
import type { CruiseStaffOptions } from '../api/cruise-staff-api'
import { describeReturnImpact } from '../model/preparation-review-model'
import { displayEmployeeName, summarizeOperationalLeadership } from './employee-identity'
import {
  analyzeHrDetailReadiness,
  describeTrackingRow,
  formatHrDate,
  formatHrDateTime,
  formatHrTime24,
  type HrDetailTabKey,
  type ReadinessState,
} from './hr-staffing-model'
import { HrAssignmentModal, type HrCandidateItem } from './HrAssignmentModal'
import { HrShiftCandidateModal } from './HrShiftCandidateModal'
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

type UnifiedShiftRow = {
  key: string
  kind: 'SERVICE' | 'ONBOARD' | 'SHORE'
  name: string
  dateLabel: string
  timeLabel: string
  startsAtMs: number
  requiredCount: number | null
  assignedIds: string[]
  staffNames: Map<string, string>
  windowId?: string
  resourceId?: string
  definitionId?: string
}

function shiftKindLabel(kind: UnifiedShiftRow['kind']): string {
  if (kind === 'SERVICE') return 'Dịch vụ'
  if (kind === 'SHORE') return 'Tour bờ'
  return 'Hoạt động trên tàu'
}

function readinessBadgeProps(state: ReadinessState): { label: string; tone: 'success' | 'warning' | 'neutral' } {
  if (state === 'MET') return { label: 'Đáp ứng', tone: 'success' }
  if (state === 'UNMET') return { label: 'Chưa đáp ứng', tone: 'warning' }
  if (state === 'UNKNOWN') return { label: 'Chưa xác định', tone: 'warning' }
  return { label: 'Không áp dụng', tone: 'neutral' }
}

export function HrStaffingDetail({
  details,
  readOnly,
  cruiseNeedsShipManager = false,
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

  // Unified shifts (SERVICE windows + ONBOARD/SHORE shifts, deduplicated with details.activities)
  const allShifts = useMemo<UnifiedShiftRow[]>(() => {
    const rows: UnifiedShiftRow[] = []
    const coveredActivityNames = new Set<string>()

    for (const win of workPlan?.windows ?? []) {
      const dateLabel = formatHrDate(win.startsAt)
      const startT = formatHrTime24(win.startsAt)
      const endT = formatHrTime24(win.endsAt)
      const staffNames = new Map<string, string>()
      for (const s of win.staff ?? []) {
        if (s.fullName?.trim()) staffNames.set(s.userId, s.fullName.trim())
      }
      if (win.kind === 'ONBOARD' || win.kind === 'SHORE') {
        coveredActivityNames.add(`${win.kind}:${win.name}`)
      }
      rows.push({
        key: `win:${win.windowId}`,
        kind: win.kind,
        name: win.name,
        dateLabel: dateLabel || 'Chưa xác định',
        timeLabel: startT && endT ? `${startT} – ${endT}` : '—',
        startsAtMs: Date.parse(win.startsAt) || Number.MAX_SAFE_INTEGER,
        requiredCount: typeof win.requiredStaffCount === 'number' ? win.requiredStaffCount : 1,
        assignedIds: win.userIds ?? [],
        staffNames,
        windowId: win.windowId,
        resourceId: win.resourceId,
        definitionId: win.definitionId,
      })
    }

    // Fallback for activities not represented in workPlan.windows
    for (const act of details.activities) {
      const actKind: 'ONBOARD' | 'SHORE' = act.kind === 'SHORE' ? 'SHORE' : 'ONBOARD'
      if (coveredActivityNames.has(`${actKind}:${act.name}`)) continue
      rows.push({
        key: `act:${act.activityId}`,
        kind: actKind,
        name: act.name,
        dateLabel: 'Chưa xác định',
        timeLabel: '—',
        startsAtMs: Number.MAX_SAFE_INTEGER,
        requiredCount:
          typeof act.requiredStaffCount === 'number' && Number.isInteger(act.requiredStaffCount) && act.requiredStaffCount > 0
            ? act.requiredStaffCount
            : null,
        assignedIds: act.staffIds,
        staffNames: new Map(),
      })
    }

    return rows.sort((a, b) => a.startsAtMs - b.startsAtMs || a.name.localeCompare(b.name, 'vi'))
  }, [workPlan, details.activities])

  const hasServingTab = serviceNeeds.length > 0 || areaNeeds.length > 0 || readiness.unknownServiceDemand
  const hasShiftsTab = allShifts.length > 0 || workPlanLoading || Boolean(workPlanError)

  const defaultTab: HrDetailTabKey = hasServingTab ? 'serving' : hasShiftsTab ? 'shifts' : 'management'
  const [selectedTab, setSelectedTab] = useState<HrDetailTabKey>(defaultTab)
  const activeTab: HrDetailTabKey =
    (selectedTab === 'serving' && !hasServingTab) || (selectedTab === 'shifts' && !hasShiftsTab)
      ? 'management'
      : selectedTab

  // Serving table state
  const [onlyShortfallServing, setOnlyShortfallServing] = useState(false)
  const [servingPage, setServingPage] = useState(1)
  const [servingPageSize, setServingPageSize] = useState<number>(10)

  // Shifts table state
  const [shiftKindFilter, setShiftKindFilter] = useState<'ALL' | 'SERVICE' | 'ONBOARD' | 'SHORE'>('ALL')
  const [shiftDateFilter, setShiftDateFilter] = useState('')
  const [onlyShortfallShifts, setOnlyShortfallShifts] = useState(false)
  const [shiftPage, setShiftPage] = useState(1)
  const [shiftPageSize, setShiftPageSize] = useState<number>(10)

  // Modals & action bar state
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

  // Serving rows (filter -> paginate)
  const unifiedServingRows = useMemo(
    () => [
      ...serviceNeeds.map(item => ({
        kind: 'service' as const,
        key: `svc:${item.serviceId}`,
        id: item.serviceId,
        name: item.serviceName,
        subLabel: 'Dịch vụ',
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
        subLabel: 'Vị trí bổ sung',
        areaName: need.areaName,
        requiredCount: need.requiredCount,
        assignedUserIds: need.assignedUserIds,
        positionCode: need.positionCode,
      })),
    ],
    [serviceNeeds, areaNeeds],
  )

  const filteredServingRows = useMemo(
    () =>
      onlyShortfallServing
        ? unifiedServingRows.filter(row => row.assignedUserIds.length < row.requiredCount)
        : unifiedServingRows,
    [unifiedServingRows, onlyShortfallServing],
  )
  const servingTotalPages = Math.max(1, Math.ceil(filteredServingRows.length / servingPageSize))
  const safeServingPage = Math.min(servingPage, servingTotalPages)
  const pagedServingRows = filteredServingRows.slice(
    (safeServingPage - 1) * servingPageSize,
    safeServingPage * servingPageSize,
  )

  // Shift dates & filtered shifts (filter -> paginate)
  const shiftDateOptions = useMemo(() => {
    const set = new Set<string>()
    for (const s of allShifts) {
      if (s.dateLabel && s.dateLabel !== 'Chưa xác định') set.add(s.dateLabel)
    }
    return [...set]
  }, [allShifts])

  const filteredShifts = useMemo(
    () =>
      allShifts.filter(row => {
        if (shiftKindFilter !== 'ALL' && row.kind !== shiftKindFilter) return false
        if (shiftDateFilter && row.dateLabel !== shiftDateFilter) return false
        if (onlyShortfallShifts) {
          if (row.requiredCount === null) return true
          return row.assignedIds.length < row.requiredCount
        }
        return true
      }),
    [allShifts, shiftKindFilter, shiftDateFilter, onlyShortfallShifts],
  )
  const shiftTotalPages = Math.max(1, Math.ceil(filteredShifts.length / shiftPageSize))
  const safeShiftPage = Math.min(shiftPage, shiftTotalPages)
  const pagedShifts = filteredShifts.slice(
    (safeShiftPage - 1) * shiftPageSize,
    safeShiftPage * shiftPageSize,
  )

  // Modal candidates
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

  const isStalePlan = Boolean(current.shipPlanStale)
  const depLabel = formatHrDateTime(current.departure)
  const retLabel = formatHrDateTime(current.returning)
  const returnImpact = describeReturnImpact(current, 'HR_RETURN_SHIP')
  const resetSummary = resetImpactCopy(current, 'HR_RETURN_SHIP') || returnImpact.impactSummary

  const readOnlyIssues = useMemo(() => {
    const list: string[] = []
    if (readiness.progress.shipPlanStale) list.push('Phương án tàu đã thay đổi')
    if (!readiness.hasOperationsManager) list.push('Thiếu Quản lý vận hành')
    if (readiness.progress.totalSlotsGap > 0) list.push(`Thiếu ${readiness.progress.totalSlotsGap} lượt nhân viên phục vụ`)
    if (readiness.windowReadiness === 'UNMET') list.push('Còn khung giờ vận hành chưa đủ nhân viên')
    if (readiness.missingActivitiesCount > 0) list.push(`Thiếu ${readiness.missingActivitiesCount} ca hoạt động / tour bờ`)
    return list
  }, [readiness])

  const tabItems: { key: HrDetailTabKey; label: string }[] = [
    ...(hasServingTab
      ? [{ key: 'serving' as const, label: `Nhân viên phục vụ (${unifiedServingRows.length})` }]
      : []),
    ...(hasShiftsTab
      ? [{ key: 'shifts' as const, label: allShifts.length > 0 ? `Ca làm việc (${allShifts.length})` : 'Ca làm việc' }]
      : []),
    { key: 'management' as const, label: 'Nhân sự quản lý' },
  ]

  const mgmtBadge = readinessBadgeProps(readiness.managementReadiness)
  const servingBadge = readinessBadgeProps(readiness.servingReadiness)
  const winBadge = readinessBadgeProps(readiness.windowReadiness)
  const actBadge = readinessBadgeProps(readiness.activityReadiness)

  return (
    <div className={styles.detailWorkspace}>
      {/* 1. Header — real workflow status only, no duplicate stale badge */}
      <header className={styles.header}>
        <div className={styles.headerCopy}>
          <div className={styles.headerTitleRow}>
            <h1 className={styles.headerTitle}>{current.cruiseName}</h1>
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
            {readOnly && (
              <>
                <span className={styles.headerMetaSep} aria-hidden="true">·</span>
                <span className={styles.headerMetaItem}>Bước xử lý: {tracking.currentStepLabel}</span>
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

      {/* 2. Single Consolidated Alert Zone */}
      {stale ? (
        <Notice tone="warning" title="Dữ liệu phương án vừa được cập nhật">
          <p>Phiên bản phương án đã thay đổi. Hãy tải lại dữ liệu mới nhất trước khi tiếp tục.</p>
          <div className={styles.alertActions}>
            <Button tone="secondary" size="compact" autoWidth onClick={onReloadStale}>
              Tải lại phiên bản mới
            </Button>
          </div>
        </Notice>
      ) : isStalePlan ? (
        <Notice tone="warning" title="Phương án tàu đã thay đổi">
          Phương án tàu đã thay đổi. Cần Quản lý tàu cập nhật trước khi tiếp tục phân công.
          {readOnly ? ' Hồ sơ hiện ở chế độ chỉ đọc đối với Quản lý nhân sự.' : ''}
        </Notice>
      ) : readOnly && readOnlyIssues.length > 0 ? (
        <Notice tone="warning" title="Hồ sơ cần rà soát">
          {readOnlyIssues.join(' · ')}. Hồ sơ đang ở chế độ chỉ đọc đối với Quản lý nhân sự.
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

      {/* Compact 4-state readiness overview (never shows 0/0 as met) */}
      <section className={styles.progressStrip} aria-label="Tóm tắt tình trạng nhân sự">
        <div className={styles.progressCell}>
          <span className={styles.progressLabel}>Nhân sự quản lý</span>
          <div className={styles.progressValueRow}>
            <Badge label={mgmtBadge.label} tone={mgmtBadge.tone} />
          </div>
          <span className={styles.progressSub}>
            {readiness.hasOperationsManager ? 'Đã có Quản lý vận hành' : 'Thiếu Quản lý vận hành'}
          </span>
        </div>

        <div className={styles.progressCell}>
          <span className={styles.progressLabel}>Nhân viên phục vụ</span>
          <div className={styles.progressValueRow}>
            <Badge label={servingBadge.label} tone={servingBadge.tone} />
          </div>
          <span className={styles.progressSub}>
            {readiness.servingReadiness === 'NOT_APPLICABLE'
              ? 'Không có nhu cầu dịch vụ/khu vực'
              : readiness.servingReadiness === 'UNKNOWN'
                ? 'Thiếu dữ liệu định biên'
                : `${readiness.progress.totalSlotsAssigned}/${readiness.progress.totalSlotsRequired} lượt (${readiness.uniqueAssignedServiceAndAreaUsers} nhân viên)`}
          </span>
        </div>

        <div className={styles.progressCell}>
          <span className={styles.progressLabel}>Khung giờ vận hành</span>
          <div className={styles.progressValueRow}>
            <Badge label={winBadge.label} tone={winBadge.tone} />
          </div>
          <span className={styles.progressSub}>
            {readiness.windowReadiness === 'UNKNOWN'
              ? 'Chưa tải hoặc thiếu dữ liệu khung giờ'
              : readiness.windowReadiness === 'NOT_APPLICABLE'
                ? 'Không có khung giờ dịch vụ'
                : readiness.progress.uncoveredWindowCount > 0
                  ? `Còn ${readiness.progress.uncoveredWindowCount} khung giờ thiếu người`
                  : 'Đã đủ nhân viên các khung giờ'}
          </span>
        </div>

        <div className={styles.progressCell}>
          <span className={styles.progressLabel}>Hoạt động và tour bờ</span>
          <div className={styles.progressValueRow}>
            <Badge label={actBadge.label} tone={actBadge.tone} />
          </div>
          <span className={styles.progressSub}>
            {readiness.activityReadiness === 'NOT_APPLICABLE'
              ? 'Không có hoạt động/tour bờ'
              : readiness.activityReadiness === 'UNKNOWN'
                ? 'Chưa xác định nhu cầu ca'
                : `${readiness.coveredActivitiesCount}/${readiness.activityCount} ca đạt`}
          </span>
        </div>
      </section>

      {/* 3. HR-Only Semantic Tabs (no Ship Reference tab!) */}
      <Tabs
        id="hr-cruise-detail-tabs"
        label="Nhóm công việc nhân sự của chuyến"
        value={activeTab}
        items={tabItems}
        onChange={setSelectedTab}
      />

      <div
        id={`hr-cruise-detail-tabs-panel-${activeTab}`}
        role="tabpanel"
        aria-labelledby={`hr-cruise-detail-tabs-tab-${activeTab}`}
        tabIndex={0}
      >
        {/* TAB: Nhân sự quản lý */}
        {activeTab === 'management' && (
          <section className={styles.sectionBlock} aria-labelledby="hr-mgmt-heading">
            <div className={styles.sectionHeader}>
              <h2 id="hr-mgmt-heading" className={styles.sectionTitle}>Nhân sự quản lý</h2>
            </div>

            <DataTable
              label="Nhân sự quản lý của chuyến"
              headers={readOnly && !cruiseNeedsShipManager ? ['Vị trí', 'Người phụ trách', 'Tình trạng'] : ['Vị trí', 'Người phụ trách', 'Tình trạng', 'Thao tác']}
            >
              <tr>
                <th scope="row">Quản lý tàu</th>
                <td>
                  {shipManagers.length > 0
                    ? shipManagers.map(m => displayEmployeeName(m)).join(', ')
                    : <span className={styles.cellSecondary}>Chưa phân công</span>}
                </td>
                <td>
                  {shipManagers.length > 0 ? (
                    <Badge label="Đã phân công" tone="success" />
                  ) : (
                    <Badge label="Chưa có người" tone="warning" />
                  )}
                </td>
                {!(readOnly && !cruiseNeedsShipManager) && (
                  <td>
                    {cruiseNeedsShipManager && canAssignCruiseStaff ? (
                      <Button
                        size="compact"
                        autoWidth
                        disabled={busy || stale}
                        onClick={() => setShipManagerModalOpen(true)}
                      >
                        Phân công
                      </Button>
                    ) : (
                      <span className={styles.cellSecondary}>—</span>
                    )}
                  </td>
                )}
              </tr>

              <tr>
                <th scope="row">Quản lý vận hành</th>
                <td>
                  {leadership.hasOperationsManager
                    ? leadership.operationsManagers.map(m => displayEmployeeName(m)).join(', ')
                    : <span className={styles.cellSecondary}>Chưa phân công</span>}
                </td>
                <td>
                  {leadership.hasOperationsManager ? (
                    <Badge label="Đã phân công" tone="success" />
                  ) : (
                    <Badge label="Chưa có người" tone="warning" />
                  )}
                </td>
                {!(readOnly && !cruiseNeedsShipManager) && (
                  <td>
                    {!readOnly && canAssignCruiseStaff ? (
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
                      <span className={styles.cellSecondary}>—</span>
                    )}
                  </td>
                )}
              </tr>

              {leadership.hasCaptain && (
                <tr>
                  <th scope="row">Thuyền trưởng</th>
                  <td>{leadership.captains.map(m => displayEmployeeName(m)).join(', ')}</td>
                  <td><Badge label="Đã phân công" tone="neutral" /></td>
                  {!(readOnly && !cruiseNeedsShipManager) && (
                    <td><span className={styles.cellSecondary}>—</span></td>
                  )}
                </tr>
              )}
            </DataTable>
          </section>
        )}

        {/* TAB: Nhân viên phục vụ (with Pagination) */}
        {activeTab === 'serving' && (
          <section className={styles.sectionBlock} aria-labelledby="hr-serving-heading">
            <div className={styles.sectionHeader}>
              <h2 id="hr-serving-heading" className={styles.sectionTitle}>Nhân viên phục vụ</h2>
              {unifiedServingRows.length > 0 && (
                <div className={styles.filterGroup} role="group" aria-label="Lọc nhu cầu nhân viên phục vụ">
                  <Button
                    size="compact"
                    autoWidth
                    tone={!onlyShortfallServing ? 'primary' : 'secondary'}
                    onClick={() => {
                      setOnlyShortfallServing(false)
                      setServingPage(1)
                    }}
                  >
                    Tất cả ({unifiedServingRows.length})
                  </Button>
                  <Button
                    size="compact"
                    autoWidth
                    tone={onlyShortfallServing ? 'primary' : 'secondary'}
                    onClick={() => {
                      setOnlyShortfallServing(true)
                      setServingPage(1)
                    }}
                  >
                    Còn thiếu ({unifiedServingRows.filter(r => r.assignedUserIds.length < r.requiredCount).length})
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
              <Empty title="Tất cả nhu cầu dịch vụ và khu vực đã đủ lượt phân công">
                <Button
                  tone="secondary"
                  size="compact"
                  autoWidth
                  onClick={() => {
                    setOnlyShortfallServing(false)
                    setServingPage(1)
                  }}
                >
                  Xem tất cả
                </Button>
              </Empty>
            ) : (
              <>
                <DataTable
                  label="Bảng phân công nhân viên phục vụ"
                  headers={
                    canAssignNeeds
                      ? ['Công việc / Dịch vụ', 'Khu vực', 'Nhu cầu', 'Nhân viên đã phân công', 'Tình trạng', 'Thao tác']
                      : ['Công việc / Dịch vụ', 'Khu vực', 'Nhu cầu', 'Nhân viên đã phân công', 'Tình trạng']
                  }
                >
                  {pagedServingRows.map(row => {
                    const gap = Math.max(0, row.requiredCount - row.assignedUserIds.length)
                    return (
                      <tr key={row.key}>
                        <th scope="row">
                          <span className={styles.cellPrimary}>{row.name}</span>
                          <span className={styles.cellSecondary}>{row.subLabel}</span>
                        </th>
                        <td>{row.areaName}</td>
                        <td style={{ fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' }}>
                          {row.assignedUserIds.length}/{row.requiredCount}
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
                          {isStalePlan ? (
                            <Badge label="Cần cập nhật" tone="warning" />
                          ) : gap > 0 ? (
                            <Badge label="Còn thiếu" tone="warning" />
                          ) : (
                            <Badge label="Đủ" tone="success" />
                          )}
                        </td>
                        {canAssignNeeds && (
                          <td>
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
                                Thêm nhân viên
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
        )}

        {/* TAB: Ca làm việc (Unified SERVICE windows + ONBOARD + SHORE shifts with filters & Pagination) */}
        {activeTab === 'shifts' && (
          <section className={styles.sectionBlock} aria-labelledby="hr-shifts-heading">
            <div className={styles.sectionHeader}>
              <h2 id="hr-shifts-heading" className={styles.sectionTitle}>Ca làm việc</h2>
              <span className={styles.sectionMeta}>Khung giờ dịch vụ, hoạt động trên tàu và tour bờ (giờ 24h)</span>
            </div>

            {allShifts.length > 0 && (
              <div className={styles.filterGroup} style={{ flexWrap: 'wrap', gap: '10px', alignItems: 'flex-end' }}>
                <Field htmlFor="hr-shift-kind-filter" label="Loại công việc">
                  <select
                    id="hr-shift-kind-filter"
                    value={shiftKindFilter}
                    onChange={event => {
                      setShiftKindFilter(event.target.value as 'ALL' | 'SERVICE' | 'ONBOARD' | 'SHORE')
                      setShiftPage(1)
                    }}
                  >
                    <option value="ALL">Tất cả</option>
                    <option value="SERVICE">Dịch vụ</option>
                    <option value="ONBOARD">Hoạt động trên tàu</option>
                    <option value="SHORE">Tour bờ</option>
                  </select>
                </Field>
                {shiftDateOptions.length > 1 && (
                  <Field htmlFor="hr-shift-date-filter" label="Ngày làm việc">
                    <select
                      id="hr-shift-date-filter"
                      value={shiftDateFilter}
                      onChange={event => {
                        setShiftDateFilter(event.target.value)
                        setShiftPage(1)
                      }}
                    >
                      <option value="">Tất cả các ngày</option>
                      {shiftDateOptions.map(day => (
                        <option key={day} value={day}>{day}</option>
                      ))}
                    </select>
                  </Field>
                )}
                <Button
                  size="compact"
                  autoWidth
                  tone={onlyShortfallShifts ? 'primary' : 'secondary'}
                  onClick={() => {
                    setOnlyShortfallShifts(prev => !prev)
                    setShiftPage(1)
                  }}
                >
                  {onlyShortfallShifts ? 'Đang lọc: Còn thiếu' : 'Chỉ ca còn thiếu'}
                </Button>
              </div>
            )}

            {workPlanLoading ? (
              <Loading label="Đang tải danh sách ca làm việc…" />
            ) : workPlanError ? (
              <Notice tone="error" title="Chưa tải được danh sách ca làm việc">
                <p>{staffingError(workPlanError)}</p>
                <Button tone="secondary" size="compact" autoWidth onClick={onRetryWorkPlan}>
                  Thử lại
                </Button>
              </Notice>
            ) : allShifts.length === 0 ? (
              <Empty title="Không có ca làm việc cần phân công" />
            ) : filteredShifts.length === 0 ? (
              <Empty title="Không có ca làm việc khớp bộ lọc">
                <Button
                  tone="secondary"
                  size="compact"
                  autoWidth
                  onClick={() => {
                    setShiftKindFilter('ALL')
                    setShiftDateFilter('')
                    setOnlyShortfallShifts(false)
                    setShiftPage(1)
                  }}
                >
                  Xóa lọc
                </Button>
              </Empty>
            ) : (
              <>
                <DataTable
                  label="Danh sách ca làm việc của chuyến"
                  headers={
                    canAssignNeeds
                      ? ['Công việc', 'Loại', 'Ngày & giờ (24h)', 'Nhu cầu', 'Người phụ trách', 'Thao tác']
                      : ['Công việc', 'Loại', 'Ngày & giờ (24h)', 'Nhu cầu', 'Người phụ trách']
                  }
                >
                  {pagedShifts.map(row => {
                    const knownReq = row.requiredCount !== null
                    const gap = knownReq ? Math.max(0, row.requiredCount! - row.assignedIds.length) : 0
                    return (
                      <tr key={row.key}>
                        <th scope="row">{row.name}</th>
                        <td>{shiftKindLabel(row.kind)}</td>
                        <td style={{ fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' }}>
                          <span className={styles.cellPrimary}>{row.dateLabel}</span>
                          <span className={styles.cellSecondary}>{row.timeLabel}</span>
                        </td>
                        <td style={{ fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' }}>
                          {knownReq ? `${row.assignedIds.length}/${row.requiredCount}` : 'Chưa xác định'}
                        </td>
                        <td>
                          {row.assignedIds.length === 0 ? (
                            <span className={styles.cellSecondary}>Chưa phân công</span>
                          ) : (
                            <div className={styles.staffChips}>
                              {row.assignedIds.map(uid => {
                                const label = row.staffNames.get(uid) || staffName(uid)
                                return (
                                  <span key={uid} className={styles.staffChip}>
                                    <span>{label}</span>
                                    {canAssignNeeds && row.kind === 'SERVICE' && row.windowId && (
                                      <button
                                        type="button"
                                        className={styles.chipRemoveBtn}
                                        disabled={disabled}
                                        aria-label={`Gỡ ${label} khỏi ${row.name}`}
                                        onClick={() => void onAssignWindow(row.windowId!, uid, false)}
                                      >
                                        Gỡ
                                      </button>
                                    )}
                                    {canAssignNeeds && (row.kind === 'ONBOARD' || row.kind === 'SHORE') && row.resourceId && (
                                      <button
                                        type="button"
                                        className={styles.chipRemoveBtn}
                                        disabled={disabled || shiftRemoveBusy}
                                        aria-label={`Gỡ ${label} khỏi ca ${row.name}`}
                                        onClick={() =>
                                          void handleRemoveActivityShift(
                                            row.kind as 'ONBOARD' | 'SHORE',
                                            row.resourceId!,
                                            uid,
                                          )
                                        }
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
                        {canAssignNeeds && (
                          <td>
                            {row.kind === 'SERVICE' && row.windowId ? (
                              <Button
                                tone="secondary"
                                size="compact"
                                autoWidth
                                disabled={disabled || optionsLoading}
                                onClick={() =>
                                  setModalTarget({
                                    kind: 'window',
                                    windowId: row.windowId!,
                                    serviceName: row.name,
                                    windowLabel: `${row.dateLabel} · ${row.timeLabel}`,
                                    missingCount: gap,
                                    assignedIds: row.assignedIds,
                                  })
                                }
                              >
                                Thêm nhân viên
                              </Button>
                            ) : (row.kind === 'ONBOARD' || row.kind === 'SHORE') && row.resourceId && row.definitionId ? (
                              <Button
                                tone="secondary"
                                size="compact"
                                autoWidth
                                disabled={disabled}
                                onClick={() =>
                                  setShiftModalTarget({
                                    kind: row.kind as 'ONBOARD' | 'SHORE',
                                    resourceId: row.resourceId!,
                                    definitionId: row.definitionId!,
                                    shiftName: row.name,
                                    windowLabel: `${row.dateLabel} · ${row.timeLabel}`,
                                    missingCount: gap,
                                  })
                                }
                              >
                                Phân ca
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
                  page={safeShiftPage}
                  pageSize={shiftPageSize}
                  totalItems={filteredShifts.length}
                  pageSizeOptions={TABLE_PAGE_OPTIONS}
                  itemLabel="ca làm việc"
                  ariaLabel="Phân trang ca làm việc"
                  onPageChange={setShiftPage}
                  onPageSizeChange={size => {
                    setShiftPageSize(size)
                    setShiftPage(1)
                  }}
                />
              </>
            )}
          </section>
        )}
      </div>

      {/* 4. Compact Sticky Action Bar (ONLY when editable) */}
      {!readOnly && (
        <footer className={styles.actionBar} role="region" aria-label="Thao tác bàn giao phương án">
          <div className={styles.actionBarRow}>
            <div className={styles.actionBarStatus}>
              {isStalePlan ? (
                <span>Cần trả phương án về Quản lý tàu để cập nhật lại.</span>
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
                    {showBlockers ? 'Ẩn chi tiết' : 'Xem chi tiết'}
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
                      setSelectedTab(blocker.targetTab)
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
