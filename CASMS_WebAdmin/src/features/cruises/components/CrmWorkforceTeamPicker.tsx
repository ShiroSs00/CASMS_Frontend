import { useEffect, useMemo, useRef, useState } from 'react'
import { ApiError } from '@/shared/api'
import { useSessionAccess } from '@/shared/auth'
import { mutationOutcomeUnknown } from '@/shared/lib/mutation-outcome'
import { Badge, Button, DataTable, Empty, Field, Modal, Notice } from '@/shared/ui'
import { supplierWorkforceApi } from '../api/supplier-workforce-api'
import {
  classifyTeamOption,
  formatWorkforceBlocker,
  formatWorkforceMoney,
  isHousekeepingTeam,
  isTeamSelectableInContext,
  pricingUnitLabel,
  resolveAssignmentProvenance,
  roleLabel,
  shouldUsePlanningEstimate,
  summarizeWorkforceTeams,
  trafficScopeLabel,
  WORKFORCE_DUTY_LABELS,
  type AssignmentDetail,
  type OfferingOption,
  type TeamOption,
  type WorkforceDuty,
} from '../model/supplier-workforce'
import styles from './CrmWorkforceWorkspace.module.css'
import { persistWorkforcePending, readWorkforcePending, type PendingWorkforceMutation } from '../model/workforce-pending'

type AvailabilityFilter = 'ALL' | 'OPERATIONAL' | 'PLANNING'
type ReconciliationPhase = 'IDLE' | 'SUBMITTING' | 'UNCERTAIN' | 'RECONCILING' | 'CONFIRMED' | 'CONFLICT'


function sameSortedIds(a: readonly string[], b: readonly string[]): boolean {
  if (a.length !== b.length) return false
  const left = [...a].sort()
  const right = [...b].sort()
  return left.every((id, idx) => id === right[idx])
}

type ScopedWorkforceRecovery = {
  intent: PendingWorkforceMutation
  phase: ReconciliationPhase
  error: string
}

const pendingWorkforceByScope = new Map<string, ScopedWorkforceRecovery>()

function workforceMutationMessage(error: unknown, fallback: string): string {
  if (error instanceof ApiError) {
    if (error.status === 401) return 'Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.'
    if (error.status === 403 || error.code === 'CRUISE_WORKFORCE_SCOPE_FORBIDDEN') {
      return 'Tài khoản không có quyền hoặc không thuộc phạm vi phụ trách chuyến này.'
    }
    if (error.code === 'WORKFORCE_TEAM_REVISION_STALE') {
      return 'Phiên bản đội nhân lực đã thay đổi trên máy chủ. Danh sách đang được tải lại; vui lòng chọn lại từ phiên bản mới nhất.'
    }
    if (error.code === 'WORKFORCE_TEAM_ALREADY_SELECTED') {
      return 'Đội nhân lực này đã được chọn cho chuyến.'
    }
    if (error.code === 'WORKFORCE_TEAM_NOT_ACTIVE') {
      return 'Đội nhân lực chưa ở trạng thái hoạt động thực tế.'
    }
    if (error.code === 'CAPTAIN_INCLUDED_IN_SHIP_CREW') {
      return 'Thuyền trưởng cần thuộc gói đội vận hành tàu có cơ cấu chức danh hợp lệ. Tải lại danh sách hoặc kiểm tra cấu hình gói với Quản lý vận hành.'
    }
    if (error.code === 'CRUISE_WORKFORCE_CAPACITY_MISMATCH') {
      return 'Đội nhân lực không khớp sức chứa hành khách, số cabin hoặc phạm vi tàu của chuyến.'
    }
    if (error.code === 'WORKFORCE_OFFERING_QUOTA_EXCEEDED') {
      return 'Vượt hạn mức số lượng trong hợp đồng cung ứng nhân lực.'
    }
    if (error.status === 409) return error.message || 'Dữ liệu đội nhân lực đã thay đổi hoặc bị trùng lịch/hạn mức. Hãy tải lại để kiểm tra.'
    if (error.status === 422) return error.message || 'Lựa chọn chưa đáp ứng điều kiện định biên hoặc chứng chỉ.'
    return error.message || fallback
  }
  return error instanceof Error ? error.message : fallback
}

type PickerProps = { cruiseId: string; teams: TeamOption[]; offerings: OfferingOption[]; assignments: AssignmentDetail[]; editable: boolean; allowPlanningContext?: boolean; refreshing: boolean; onMutated: () => void }
export function CrmWorkforceTeamPicker(props: PickerProps) {
  const access = useSessionAccess()
  return <WorkforceTeamPickerContent key={`${access.userId}:${props.cruiseId}`} {...props} />
}

function WorkforceTeamPickerContent({
  cruiseId,
  teams,
  offerings,
  assignments,
  editable,
  allowPlanningContext = false,
  refreshing,
  onMutated,
}: {
  cruiseId: string
  teams: TeamOption[]
  offerings: OfferingOption[]
  assignments: AssignmentDetail[]
  editable: boolean
  allowPlanningContext?: boolean
  refreshing: boolean
  onMutated: () => void
}) {
  const access = useSessionAccess()
  const selectableOfferings = offerings.filter(item => item.duty !== 'CAPTAIN')
  const actorId = access.userId?.trim() ?? ''
  const scopeKey = `${actorId}:${cruiseId}`
  const scopeRef = useRef(scopeKey)
  const mountedRef = useRef(true)

  const initialRecovery = pendingWorkforceByScope.get(scopeKey) ?? null
  const [search, setSearch] = useState('')
  const [availability, setAvailability] = useState<AvailabilityFilter>('ALL')
  const [busyKey, setBusyKey] = useState('')
  const [restored] = useState(() => readWorkforcePending(actorId, cruiseId))
  const [storageFailure, setStorageFailure] = useState(restored.invalid)
  const initialIntent = initialRecovery?.intent ?? restored.intent
  const [error, setError] = useState(
    initialRecovery?.error
    ?? (restored.intent ? 'Thao tác phân công trước chưa được đối chiếu. Kiểm tra trạng thái trước khi tiếp tục.' : ''),
  )
  const [reconciliationPhase, setReconciliationPhase] = useState<ReconciliationPhase>(
    initialRecovery?.phase ?? (restored.intent || restored.invalid ? 'UNCERTAIN' : 'IDLE'),
  )
  const [reconciliationScope, setReconciliationScope] = useState<string>(scopeKey)
  const [pendingMutation, updatePendingMutation] = useState<PendingWorkforceMutation | null>(initialIntent)
  const [cancelTarget, setCancelTarget] = useState<AssignmentDetail | null>(null)
  const [selectedOfferingId, setSelectedOfferingId] = useState('')
  const [selectedMemberIds, setSelectedMemberIds] = useState<string[]>([])
  const lock = useRef(false)
  function setPendingMutation(intent: PendingWorkforceMutation | null) {
    const persisted = persistWorkforcePending(actorId, cruiseId, intent)
    setStorageFailure(!persisted)
    if (persisted || intent) updatePendingMutation(intent)
    return persisted
  }

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
    }
  }, [])

  useEffect(() => {
    scopeRef.current = scopeKey
  }, [scopeKey])

  function persistScopeRecovery(capturedScope: string, next: ScopedWorkforceRecovery | null) {
    if (next) pendingWorkforceByScope.set(capturedScope, next)
    else pendingWorkforceByScope.delete(capturedScope)
  }

  const scopedSaved = reconciliationScope === scopeKey ? null : (pendingWorkforceByScope.get(scopeKey) ?? null)
  const effectivePendingCandidate = reconciliationScope === scopeKey ? pendingMutation : (scopedSaved?.intent ?? null)
  const activePending =
    effectivePendingCandidate && effectivePendingCandidate.actorId === actorId && effectivePendingCandidate.cruiseId === cruiseId
      ? effectivePendingCandidate
      : null
  const activePhase: ReconciliationPhase = reconciliationScope === scopeKey ? reconciliationPhase : (scopedSaved?.phase ?? 'IDLE')
  const activeError = reconciliationScope === scopeKey ? error : (scopedSaved?.error ?? '')
  const uncertain = storageFailure || activePhase === 'UNCERTAIN' || activePhase === 'RECONCILING' || activePhase === 'CONFLICT'
  const isCurrentScope = (capturedScope: string) => mountedRef.current && scopeRef.current === capturedScope

  const activeAssignments = useMemo(
    () => assignments.filter(item => item.status !== 'CANCELLED'),
    [assignments],
  )
  const assignedTeamIds = useMemo(
    () => new Set(activeAssignments.map(item => item.teamId).filter((id): id is string => Boolean(id))),
    [activeAssignments],
  )

  const teamSummary = useMemo(
    () => summarizeWorkforceTeams(teams, assignedTeamIds, allowPlanningContext),
    [teams, assignedTeamIds, allowPlanningContext],
  )
  const operationalCount = teamSummary.operationalEligibleCount
  const planningCount = teamSummary.planningEligibleCount
  const selectableCount = teamSummary.eligibleCount

  const effectiveAvailability: AvailabilityFilter =
    availability === 'PLANNING' && (!allowPlanningContext || planningCount === 0)
      ? 'ALL'
      : availability === 'OPERATIONAL' && operationalCount === 0
        ? 'ALL'
        : availability

  const normalizedSearch = search.trim().toLocaleLowerCase('vi')
  const filteredTeams = useMemo(
    () =>
      teams.filter(team => {
        if (!isTeamSelectableInContext(team, allowPlanningContext) || assignedTeamIds.has(team.teamId)) return false
        const category = classifyTeamOption(team)
        if (effectiveAvailability === 'OPERATIONAL' && category !== 'OPERATIONAL') return false
        if (effectiveAvailability === 'PLANNING' && category !== 'PLANNING') return false
        if (!normalizedSearch) return true
        const roleText = Object.keys(team.roleCounts).map(roleLabel).join(' ')
        return `${team.teamName} ${team.teamCode} ${team.supplierName} ${team.teamType} ${roleText}`
          .toLocaleLowerCase('vi')
          .includes(normalizedSearch)
      }),
    [teams, effectiveAvailability, normalizedSearch, allowPlanningContext, assignedTeamIds],
  )

  const shipTeams = useMemo(() => filteredTeams.filter(team => !isHousekeepingTeam(team)), [filteredTeams])
  const housekeepingTeams = useMemo(() => filteredTeams.filter(team => isHousekeepingTeam(team)), [filteredTeams])

  const selectedOffering = useMemo(
    () => offerings.find(item => item.offeringId === selectedOfferingId && item.duty !== 'CAPTAIN') ?? null,
    [offerings, selectedOfferingId],
  )

  async function assignTeam(team: TeamOption) {
    const canSelect = isTeamSelectableInContext(team, allowPlanningContext)
    if (!editable || !actorId || lock.current || refreshing || uncertain || !canSelect || assignedTeamIds.has(team.teamId)) return
    const capturedScope = scopeKey
    const usePlanning = shouldUsePlanningEstimate(team)
    const intent: PendingWorkforceMutation = {
      kind: 'TEAM',
      actorId,
      cruiseId,
      teamId: team.teamId,
      expectedTeamRevision: team.revision,
      planningMode: usePlanning,
      existingAssignmentIds: new Set(activeAssignments.map(item => item.assignmentId)),
    }
    if (!setPendingMutation(intent)) return
    lock.current = true
    setBusyKey(`team:${team.teamId}`)
    setReconciliationScope(capturedScope)
    setReconciliationPhase('SUBMITTING')
    setError('')
    try {
      const saved = await supplierWorkforceApi.selectTeam(cruiseId, {
        teamId: team.teamId,
        expectedTeamRevision: team.revision,
        ...(usePlanning ? { allowPlanningEstimate: true } : {}),
      })
      if (!isCurrentScope(capturedScope)) return
      const directVerified =
        Boolean(saved.assignmentId)
        && !intent.existingAssignmentIds.has(saved.assignmentId)
        && saved.teamId === intent.teamId
        && typeof saved.teamRevision === 'number'
        && saved.teamRevision === intent.expectedTeamRevision
      if (!directVerified) {
        const msg = 'Phản hồi lưu đội nhân lực chưa đủ căn cứ xác nhận phiên bản. Đang đối chiếu trạng thái từ máy chủ.'
        setPendingMutation(intent)
        setReconciliationPhase('UNCERTAIN')
        setError(msg)
        persistScopeRecovery(capturedScope, { intent, phase: 'UNCERTAIN', error: msg })
        lock.current = false
        await reconcilePendingMutation(intent, capturedScope)
        return
      }
      const summary = await supplierWorkforceApi.summary(cruiseId)
      if (!isCurrentScope(capturedScope)) return
      const created = summary.assignments.filter(
        item => item.status !== 'CANCELLED' && item.teamId === intent.teamId && !intent.existingAssignmentIds.has(item.assignmentId),
      )
      if (created.length !== 1 || created[0].assignmentId !== saved.assignmentId || created[0].teamRevisionSnapshot !== intent.expectedTeamRevision) {
        throw new ApiError('Kết quả đọc lại chưa khớp phân công vừa gửi. Đối chiếu trạng thái trước khi tiếp tục.', 502)
      }
      setPendingMutation(null)
      setReconciliationPhase('CONFIRMED')
      persistScopeRecovery(capturedScope, null)
      onMutated()
    } catch (cause) {
      if (!isCurrentScope(capturedScope)) return
      const msg = workforceMutationMessage(cause, 'Chưa phân công được đội nhân lực.')
      if (mutationOutcomeUnknown(cause)) {
        setPendingMutation(intent)
        setReconciliationPhase('UNCERTAIN')
        persistScopeRecovery(capturedScope, { intent, phase: 'UNCERTAIN', error: msg })
      } else {
        setPendingMutation(null)
        setReconciliationPhase('IDLE')
      }
      setError(msg)
      if (cause instanceof ApiError && (cause.status === 409 || cause.code === 'WORKFORCE_TEAM_REVISION_STALE')) onMutated()
    } finally {
      lock.current = false
      if (mountedRef.current) setBusyKey('')
    }
  }

  async function confirmCancelAssignment() {
    if (!cancelTarget || !editable || !actorId || lock.current || refreshing || uncertain) return
    const capturedScope = scopeKey
    const intent: PendingWorkforceMutation = {
      kind: 'CANCEL',
      actorId,
      cruiseId,
      assignmentId: cancelTarget.assignmentId,
    }
    if (!setPendingMutation(intent)) return
    lock.current = true
    setBusyKey(`cancel:${cancelTarget.assignmentId}`)
    setReconciliationScope(capturedScope)
    setReconciliationPhase('SUBMITTING')
    setError('')
    try {
      await supplierWorkforceApi.cancelAssignment(cruiseId, cancelTarget.assignmentId)
      if (!isCurrentScope(capturedScope)) return
      setCancelTarget(null)
      setPendingMutation(null)
      setReconciliationPhase('CONFIRMED')
      persistScopeRecovery(capturedScope, null)
      onMutated()
    } catch (cause) {
      if (!isCurrentScope(capturedScope)) return
      const msg = workforceMutationMessage(cause, 'Chưa hủy được phân công nhân lực.')
      if (mutationOutcomeUnknown(cause)) {
        setPendingMutation(intent)
        setReconciliationPhase('UNCERTAIN')
        setCancelTarget(null)
        persistScopeRecovery(capturedScope, { intent, phase: 'UNCERTAIN', error: msg })
      } else {
        setPendingMutation(null)
        setReconciliationPhase('IDLE')
      }
      setError(msg)
    } finally {
      lock.current = false
      if (mountedRef.current) setBusyKey('')
    }
  }

  async function assignIndividualMembers() {
    if (!editable || !actorId || !selectedOffering || selectedMemberIds.length === 0 || lock.current || refreshing || uncertain) return
    const capturedScope = scopeKey
    const intent: PendingWorkforceMutation = {
      kind: 'INDIVIDUAL',
      actorId,
      cruiseId,
      offeringId: selectedOffering.offeringId,
      duty: selectedOffering.duty as WorkforceDuty,
      memberIds: [...selectedMemberIds],
      existingAssignmentIds: new Set(activeAssignments.map(item => item.assignmentId)),
    }
    if (!setPendingMutation(intent)) return
    lock.current = true
    setBusyKey(`offering:${selectedOffering.offeringId}`)
    setReconciliationScope(capturedScope)
    setReconciliationPhase('SUBMITTING')
    setError('')
    try {
      const saved = await supplierWorkforceApi.selectIndividual(cruiseId, {
        offeringId: selectedOffering.offeringId,
        duty: selectedOffering.duty as WorkforceDuty,
        memberIds: selectedMemberIds,
      })
      if (!isCurrentScope(capturedScope)) return
      const directVerified =
        Boolean(saved.assignmentId)
        && !intent.existingAssignmentIds.has(saved.assignmentId)
        && saved.offeringId === intent.offeringId
        && saved.duty === intent.duty
        && sameSortedIds(saved.memberIds, intent.memberIds)
      if (!directVerified) {
        const msg = 'Phản hồi lưu nhân sự thuê ngoài chưa đủ căn cứ xác nhận. Đang đối chiếu trạng thái từ máy chủ.'
        setPendingMutation(intent)
        setReconciliationPhase('UNCERTAIN')
        setError(msg)
        persistScopeRecovery(capturedScope, { intent, phase: 'UNCERTAIN', error: msg })
        lock.current = false
        await reconcilePendingMutation(intent, capturedScope)
        return
      }
      setPendingMutation(null)
      setReconciliationPhase('CONFIRMED')
      persistScopeRecovery(capturedScope, null)
      setSelectedMemberIds([])
      setSelectedOfferingId('')
      onMutated()
    } catch (cause) {
      if (!isCurrentScope(capturedScope)) return
      const msg = workforceMutationMessage(cause, 'Chưa phân công được nhân sự thuê ngoài.')
      if (mutationOutcomeUnknown(cause)) {
        setPendingMutation(intent)
        setReconciliationPhase('UNCERTAIN')
        persistScopeRecovery(capturedScope, { intent, phase: 'UNCERTAIN', error: msg })
      } else {
        setPendingMutation(null)
        setReconciliationPhase('IDLE')
      }
      setError(msg)
      if (cause instanceof ApiError && cause.status === 409) onMutated()
    } finally {
      lock.current = false
      if (mountedRef.current) setBusyKey('')
    }
  }

  async function reconcilePendingMutation(overrideIntent?: PendingWorkforceMutation, overrideScope?: string) {
    if (lock.current) return
    const targetIntent = overrideIntent ?? activePending
    const capturedScope = overrideScope ?? scopeKey
    if (!targetIntent && storageFailure) return
    if (!targetIntent || targetIntent.actorId !== actorId || targetIntent.cruiseId !== cruiseId) {
      setReconciliationPhase('IDLE')
      setError('')
      setPendingMutation(null)
      persistScopeRecovery(capturedScope, null)
      onMutated()
      return
    }
    lock.current = true
    setBusyKey('reconcile')
    setReconciliationScope(capturedScope)
    setReconciliationPhase('RECONCILING')
    try {
      const summary = await supplierWorkforceApi.summary(cruiseId)
      if (!isCurrentScope(capturedScope)) return

      if (targetIntent.kind === 'CANCEL') {
        const target = summary.assignments.find(item => item.assignmentId === targetIntent.assignmentId)
        if (target?.status === 'CANCELLED') {
          setPendingMutation(null)
          setReconciliationPhase('CONFIRMED')
          setError('')
          persistScopeRecovery(capturedScope, null)
          onMutated()
        } else {
          const msg = !target
            ? 'Không tìm thấy bản ghi phân công để xác nhận trạng thái hủy. Vui lòng đối chiếu lại trước khi thực hiện thao tác tiếp theo.'
            : 'Chưa xác nhận được kết quả hủy phân công. Đối chiếu lại trước khi thực hiện thao tác tiếp theo.'
          setReconciliationPhase('UNCERTAIN')
          setError(msg)
          persistScopeRecovery(capturedScope, { intent: targetIntent, phase: 'UNCERTAIN', error: msg })
          onMutated()
        }
        return
      }

      const created = summary.assignments.filter(
        item => item.status !== 'CANCELLED' && !targetIntent.existingAssignmentIds.has(item.assignmentId),
      )

      if (targetIntent.kind === 'TEAM') {
        const sameTeam = created.filter(item => item.teamId === targetIntent.teamId)
        const exactMatch = sameTeam.filter(
          item =>
            typeof item.teamRevisionSnapshot === 'number'
            && item.teamRevisionSnapshot === targetIntent.expectedTeamRevision,
        )
        const mismatchedRevision = sameTeam.filter(
          item =>
            typeof item.teamRevisionSnapshot !== 'number'
            || item.teamRevisionSnapshot !== targetIntent.expectedTeamRevision,
        )
        if (mismatchedRevision.length > 0) {
          const msg = 'Phân công mới trên máy chủ không khớp phiên bản đội đã gửi hoặc thiếu thông tin phiên bản. Kiểm tra danh sách phân công hiện hành trước khi thao tác tiếp.'
          setReconciliationPhase('CONFLICT')
          setError(msg)
          persistScopeRecovery(capturedScope, { intent: targetIntent, phase: 'CONFLICT', error: msg })
          onMutated()
          return
        }
        if (exactMatch.length === 1) {
          setPendingMutation(null)
          setReconciliationPhase('CONFIRMED')
          setError('')
          persistScopeRecovery(capturedScope, null)
          onMutated()
        } else if (exactMatch.length === 0) {
          const msg = 'Chưa xác nhận được kết quả phân công. Đối chiếu lại trước khi thực hiện thao tác tiếp theo.'
          setReconciliationPhase('UNCERTAIN')
          setError(msg)
          persistScopeRecovery(capturedScope, { intent: targetIntent, phase: 'UNCERTAIN', error: msg })
          onMutated()
        } else {
          const msg = 'Phát hiện nhiều bản ghi phân công mới cùng đội. Vui lòng kiểm tra danh sách phân công hiện hành.'
          setReconciliationPhase('CONFLICT')
          setError(msg)
          persistScopeRecovery(capturedScope, { intent: targetIntent, phase: 'CONFLICT', error: msg })
          onMutated()
        }
        return
      }

      const matched = created.filter(
        item =>
          item.offeringId === targetIntent.offeringId
          && item.duty === targetIntent.duty
          && sameSortedIds(item.memberIds, targetIntent.memberIds),
      )
      if (matched.length === 1) {
        setPendingMutation(null)
        setReconciliationPhase('CONFIRMED')
        setError('')
        persistScopeRecovery(capturedScope, null)
        setSelectedMemberIds([])
        setSelectedOfferingId('')
        onMutated()
      } else if (matched.length === 0) {
        const msg = 'Chưa xác nhận được kết quả phân công. Đối chiếu lại trước khi thực hiện thao tác tiếp theo.'
        setReconciliationPhase('UNCERTAIN')
        setError(msg)
        persistScopeRecovery(capturedScope, { intent: targetIntent, phase: 'UNCERTAIN', error: msg })
        onMutated()
      } else {
        const msg = 'Phát hiện nhiều bản ghi phân công mới cần đối chiếu thủ công. Vui lòng kiểm tra danh sách đã phân công.'
        setReconciliationPhase('CONFLICT')
        setError(msg)
        persistScopeRecovery(capturedScope, { intent: targetIntent, phase: 'CONFLICT', error: msg })
        onMutated()
      }
    } catch (cause) {
      if (!isCurrentScope(capturedScope)) return
      const msg = workforceMutationMessage(cause, 'Chưa đối chiếu được trạng thái từ máy chủ. Thử đối chiếu lại trước khi gửi tiếp.')
      setReconciliationPhase('UNCERTAIN')
      setError(msg)
      persistScopeRecovery(capturedScope, { intent: targetIntent, phase: 'UNCERTAIN', error: msg })
    } finally {
      lock.current = false
      if (mountedRef.current) setBusyKey('')
    }
  }

  function acknowledgeConflictResolution() {
    if (lock.current || activePhase !== 'CONFLICT') return
    setPendingMutation(null)
    setReconciliationPhase('IDLE')
    setError('')
    persistScopeRecovery(scopeKey, null)
    onMutated()
  }

  function renderTeamList(list: TeamOption[], emptyLabel: string) {
    if (!list.length) {
      return <Empty title={normalizedSearch || availability !== 'ALL' ? 'Không có đội phù hợp bộ lọc' : emptyLabel} />
    }
    return (
      <div className={styles.teamList}>
        {list.map(team => {
          const isAssigned = assignedTeamIds.has(team.teamId)
          const category = classifyTeamOption(team)
          const canSelect = isTeamSelectableInContext(team, allowPlanningContext)
          const roleEntries = Object.entries(team.roleCounts).filter(([, count]) => count > 0)
          const validCredentialCount = team.members.filter(member => member.selectable).length
          const displayBlockers = category === 'PLANNING'
            ? team.operationalBlockers
            : category === 'BLOCKED'
              ? (team.planningBlockers.length > 0 ? team.planningBlockers : team.blockers)
              : team.blockers
          return (
            <article
              key={team.teamId}
              className={styles.teamCard}
              data-assigned={isAssigned}
              data-selectable={canSelect}
              data-category={category}
            >
              <div className={styles.teamCardHead}>
                <div className={styles.teamIdentity}>
                  <div className={styles.teamTitleRow}>
                    <strong>{team.teamName}</strong>
                    <span className={styles.teamCode}>{team.teamCode}</span>
                    {isAssigned ? (
                      <Badge
                        label={category === 'PLANNING' ? 'Đã chọn (lập dự toán)' : 'Đã phân công'}
                        tone={category === 'PLANNING' ? 'info' : 'success'}
                      />
                    ) : category === 'OPERATIONAL' ? (
                      <Badge label="Đội nhân sự đủ điều kiện vận hành" tone="success" />
                    ) : category === 'PLANNING' ? (
                      <Badge label="Đội nhân sự phục vụ lập dự toán" tone="info" />
                    ) : (
                      <Badge label="Đội nhân sự chưa đủ điều kiện sử dụng" tone="warning" />
                    )}
                  </div>
                  <p className={styles.muted}>
                    Nhà cung ứng: <strong>{team.supplierName}</strong> · Loại đội: {isHousekeepingTeam(team) ? 'Buồng phòng' : 'Vận hành tàu'} · Phạm vi: {trafficScopeLabel(team.trafficScope)}
                  </p>
                  <p className={styles.muted}>
                    Số người theo gói: <strong>{team.plannedHeadcount}</strong> người
                    {team.members.length > 0 && ` · Hồ sơ cá nhân lịch sử: ${team.members.length} người · Hợp lệ chứng chỉ: ${validCredentialCount}`}
                  </p>
                </div>
                <div className={styles.teamPricing}>
                  <span className={styles.teamTotal}>{formatWorkforceMoney(team.estimatedTotalCostVnd, team.currency)}</span>
                  <span className={styles.teamPriceMeta}>
                    {pricingUnitLabel(team.pricingUnit)} · {formatWorkforceMoney(team.unitCostVnd, team.currency)}
                  </span>
                  <span className={styles.teamPriceMeta}>
                    {team.billableDays} ngày tính phí · SL tính phí: {team.billableQuantity}
                  </span>
                </div>
              </div>

              {roleEntries.length > 0 && (
                <div className={styles.chipList} aria-label="Định biên theo chức danh">
                  {roleEntries.map(([code, count]) => (
                    <span key={code} className={styles.chip}>
                      {roleLabel(code)}: {count}
                    </span>
                  ))}
                </div>
              )}

              {displayBlockers.length > 0 && (
                <ul className={styles.blockerList} aria-label="Điều kiện còn thiếu">
                  {displayBlockers.map((blocker, idx) => (
                    <li key={`${team.teamId}:blk:${idx}`}>{formatWorkforceBlocker(blocker)}</li>
                  ))}
                </ul>
              )}

              {team.members.length > 0 && (
                <details>
                  <summary className={styles.muted}>
                    Xem danh sách nhân sự thực tế &amp; chứng chỉ ({team.members.length} người)
                  </summary>
                  <ul className={styles.blockerList}>
                    {team.members.map(member => (
                      <li key={member.memberId}>
                        {member.fullName} ({roleLabel(member.positionCode)}) — {member.selectable ? 'Đạt chứng chỉ' : member.blockers.map(formatWorkforceBlocker).join('; ')}
                      </li>
                    ))}
                  </ul>
                </details>
              )}

              <div className={styles.teamFooter}>
                <span className={styles.muted}>
                  Khách: {team.minPassengers}–{team.maxPassengers}
                  {team.maxCabins != null ? ` · Tối đa ${team.maxCabins} cabin` : ''} · {team.minTripDays}–{team.maxTripDays} ngày
                </span>
                {editable && !isAssigned && (
                  <Button
                    size="compact"
                    autoWidth
                    tone={category === 'PLANNING' ? 'secondary' : 'primary'}
                    busy={busyKey === `team:${team.teamId}`}
                    disabled={!canSelect || Boolean(busyKey) || refreshing || uncertain}
                    onClick={() => void assignTeam(team)}
                  >
                    {category === 'PLANNING' ? 'Chọn đội để lập dự toán' : 'Phân công đội nhân sự'}
                  </Button>
                )}
              </div>
            </article>
          )
        })}
      </div>
    )
  }

  return (
    <div className={styles.sectionGrid}>
      {storageFailure && <Notice tone="warning" title="Chưa lưu được thông tin đối chiếu">
        Không gửi thêm phân công. Kiểm tra quyền lưu dữ liệu của trình duyệt và đối chiếu danh sách hiện hành trước khi tiếp tục.
      </Notice>}
      {activeError && (
        <Notice
          title={activePhase === 'CONFLICT' ? 'Phát hiện xung đột phân công nhân lực' : 'Chưa cập nhật được đội nhân lực'}
          tone={activePhase === 'CONFLICT' ? 'warning' : 'error'}
        >
          <p>{activeError}</p>
          {uncertain && (
            <div className={styles.chipList}>
              <Button
                tone="secondary"
                size="compact"
                autoWidth
                busy={busyKey === 'reconcile'}
                onClick={() => void reconcilePendingMutation()}
              >
                Đối chiếu trạng thái
              </Button>
              {activePhase === 'CONFLICT' && (
                <Button
                  tone="text"
                  size="compact"
                  autoWidth
                  disabled={busyKey === 'reconcile'}
                  onClick={acknowledgeConflictResolution}
                >
                  Đã kiểm tra danh sách hiện hành
                </Button>
              )}
            </div>
          )}
        </Notice>
      )}

      {activeAssignments.length > 0 && (
        <div className={styles.teamGroup}>
          <div className={styles.groupHeader}>
            <h3>Đội và nhân sự thuê ngoài đã phân công ({activeAssignments.length})</h3>
          </div>
          <DataTable
            label="Danh sách phân công nhân lực thuê ngoài"
            numericColumns={[2, 3, 4]}
            headers={['Đội / Gói', 'Phân loại', 'Quân số / Ngày', 'Đơn giá & SL tính phí', 'Thành tiền xác nhận', 'Thao tác']}
          >
            {activeAssignments.map(item => {
              const provenance = resolveAssignmentProvenance(item, teams)
              const provenanceLabel = provenance === 'OPERATIONAL'
                ? 'Vận hành thực tế'
                : provenance === 'PLANNING_ESTIMATE'
                  ? 'Lập dự toán (chưa vận hành)'
                  : item.teamId
                    ? 'Chưa xác minh nguồn gốc'
                    : item.duty
                      ? WORKFORCE_DUTY_LABELS[item.duty]
                      : 'Nhân sự lẻ'
              const provenanceTone = provenance === 'OPERATIONAL'
                ? 'success'
                : provenance === 'PLANNING_ESTIMATE'
                  ? 'info'
                  : 'neutral'
              return (
              <tr key={item.assignmentId}>
                <th scope="row">
                  <div>{item.teamName || (item.duty ? WORKFORCE_DUTY_LABELS[item.duty] : 'Phân công nhân lực')}</div>
                  {item.teamCode && (
                    <span className={styles.teamCode}>
                      {item.teamCode}
                      {item.teamRevisionSnapshot != null ? ` · phiên bản ${item.teamRevisionSnapshot}` : ''}
                    </span>
                  )}
                </th>
                <td>
                  <Badge label={provenanceLabel} tone={provenanceTone} />
                </td>
                <td className={styles.number}>
                  <div>Dự kiến: {item.headcountSnapshot ?? item.memberIds.length} · Thực tế: {item.memberIds.length}</div>
                  {item.billableDaysSnapshot != null ? <span className={styles.teamPriceMeta}>{item.billableDaysSnapshot} ngày</span> : null}
                </td>
                <td className={styles.number}>
                  <div>{formatWorkforceMoney(item.unitCostVnd, item.currency)}</div>
                  <span className={styles.teamPriceMeta}>
                    {pricingUnitLabel(item.pricingUnit)}
                    {item.quantity != null ? ` × ${item.quantity}` : ''}
                  </span>
                </td>
                <td className={styles.number}>
                  <strong>{formatWorkforceMoney(item.totalCostVnd, item.currency)}</strong>
                </td>
                <td>
                  {editable ? (
                    <Button
                      tone="text"
                      size="compact"
                      autoWidth
                      disabled={Boolean(busyKey) || refreshing || uncertain}
                      onClick={() => setCancelTarget(item)}
                    >
                      Gỡ phân công
                    </Button>
                  ) : (
                    <span className={styles.muted}>Chỉ xem</span>
                  )}
                </td>
              </tr>
              )
            })}
          </DataTable>
        </div>
      )}

      {selectableCount === 0 ? (
        <Empty title="Chưa có đội nhân lực phù hợp với chuyến này.">
          <p>Đối chiếu sức chứa, phạm vi hợp đồng và điều kiện của gói cung ứng. Định biên vận hành hợp lệ phải hoàn tất trước khi trình hồ sơ chuyến.</p>
        </Empty>
      ) : (
        <>
          <div className={styles.toolbar}>
            <div className={styles.toolbarSearch}>
              <Field htmlFor="workforce-team-search" label="Tìm đội nhân lực thuê ngoài">
                <input
                  id="workforce-team-search"
                  type="search"
                  placeholder="Tên đội, mã đội, nhà cung ứng hoặc vị trí…"
                  value={search}
                  onChange={event => setSearch(event.target.value)}
                />
              </Field>
            </div>
            {(operationalCount > 0 && planningCount > 0 && allowPlanningContext) && (
              <div className={styles.filterGroup} role="group" aria-label="Lọc theo phân loại sẵn sàng">
                {([
                  ['ALL', `Tất cả (${selectableCount})`],
                  ['OPERATIONAL', `Đủ điều kiện vận hành (${operationalCount})`],
                  ['PLANNING', `Dự toán (${planningCount})`],
                ] as const).map(([key, label]) => (
                  <Button
                    key={key}
                    size="compact"
                    autoWidth
                    tone={effectiveAvailability === key ? 'primary' : 'secondary'}
                    onClick={() => setAvailability(key)}
                  >
                    {label}
                  </Button>
                ))}
              </div>
            )}
          </div>

          {shipTeams.length > 0 && (
            <div className={styles.teamGroup}>
              <div className={styles.groupHeader}>
                <h3>Đội vận hành tàu ({shipTeams.length})</h3>
              </div>
              {renderTeamList(shipTeams, 'Chưa có lựa chọn phù hợp.')}
            </div>
          )}

          {housekeepingTeams.length > 0 && (
            <div className={styles.teamGroup}>
              <div className={styles.groupHeader}>
                <h3>Đội buồng phòng ({housekeepingTeams.length})</h3>
              </div>
              {renderTeamList(housekeepingTeams, 'Chưa có lựa chọn phù hợp.')}
            </div>
          )}

          {shipTeams.length === 0 && housekeepingTeams.length === 0 && (
            <Empty title="Không có đội phù hợp bộ lọc hiện tại.">
              <Button
                tone="secondary"
                size="compact"
                autoWidth
                onClick={() => {
                  setSearch('')
                  setAvailability('ALL')
                }}
              >
                Xóa bộ lọc
              </Button>
            </Empty>
          )}
        </>
      )}

      {editable && selectableOfferings.length > 0 && (
        <div className={styles.teamGroup}>
          <div className={styles.groupHeader}>
            <h3>Chọn nhân sự lẻ theo gói cung ứng (bổ sung khi cần)</h3>
          </div>
          <div className={styles.individualBox}>
            <Field htmlFor="workforce-individual-offering" label="Gói cung ứng nhân sự lẻ">
              <select
                id="workforce-individual-offering"
                value={selectedOfferingId}
                disabled={Boolean(busyKey) || refreshing || uncertain}
                onChange={event => {
                  setSelectedOfferingId(event.target.value)
                  setSelectedMemberIds([])
                }}
              >
                <option value="">Chọn gói cung ứng theo vị trí</option>
                {selectableOfferings.map(off => (
                  <option key={off.offeringId} value={off.offeringId}>
                    {WORKFORCE_DUTY_LABELS[off.duty]} · {off.supplierName} ({formatWorkforceMoney(off.unitCost, off.currency)} / {pricingUnitLabel(off.unit)})
                  </option>
                ))}
              </select>
            </Field>
            {selectedOffering && (
              <>
                {selectedOffering.members.length > 0 ? (
                  <div className={styles.memberGrid}>
                    {selectedOffering.members.map(member => {
                      const checked = selectedMemberIds.includes(member.memberId)
                      return (
                        <label
                          key={member.memberId}
                          className={styles.memberCheck}
                          data-disabled={!member.selectable}
                        >
                          <span className={styles.memberCheckTop}>
                            <input
                              type="checkbox"
                              checked={checked}
                              disabled={!member.selectable || Boolean(busyKey) || refreshing || uncertain}
                              onChange={() =>
                                setSelectedMemberIds(prev =>
                                  prev.includes(member.memberId)
                                    ? prev.filter(id => id !== member.memberId)
                                    : [...prev, member.memberId],
                                )
                              }
                            />
                            <strong>{member.fullName}</strong>
                          </span>
                          <span className={styles.muted}>
                            {[member.memberCode, roleLabel(member.positionCode), member.credentialValidUntil ? `Chứng chỉ đến ${member.credentialValidUntil}` : null]
                              .filter(Boolean)
                              .join(' · ')}
                          </span>
                          {!member.selectable && member.blockers.length > 0 && (
                            <span className={styles.blockerList}>
                              {member.blockers.map(formatWorkforceBlocker).join('; ')}
                            </span>
                          )}
                        </label>
                      )
                    })}
                  </div>
                ) : (
                  <Empty title="Gói cung ứng này chưa có thành viên khả dụng" />
                )}
                <div className={styles.formActions}>
                  <span className={styles.muted}>Đã chọn {selectedMemberIds.length} nhân sự</span>
                  <Button
                    size="compact"
                    autoWidth
                    busy={busyKey === `offering:${selectedOffering.offeringId}`}
                    disabled={selectedMemberIds.length === 0 || Boolean(busyKey) || refreshing || uncertain}
                    onClick={() => void assignIndividualMembers()}
                  >
                    Phân công nhân sự đã chọn
                  </Button>
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {cancelTarget && (
        <Modal
          title="Gỡ phân công nhân lực thuê ngoài?"
          description={cancelTarget.teamName || (cancelTarget.duty ? WORKFORCE_DUTY_LABELS[cancelTarget.duty] : undefined)}
          busy={busyKey === `cancel:${cancelTarget.assignmentId}`}
          protectChanges={false}
          onClose={() => { if (!busyKey) setCancelTarget(null) }}
          footer={
            <>
              <Button tone="secondary" disabled={Boolean(busyKey)} onClick={() => setCancelTarget(null)}>
                Hủy
              </Button>
              <Button
                tone="danger"
                busy={busyKey === `cancel:${cancelTarget.assignmentId}`}
                disabled={Boolean(busyKey)}
                onClick={() => void confirmCancelAssignment()}
              >
                Xác nhận gỡ
              </Button>
            </>
          }
        >
          <p>Phân công này sẽ bị hủy khỏi chuyến và máy chủ sẽ tính lại trạng thái đáp ứng định biên nhân lực.</p>
        </Modal>
      )}
    </div>
  )
}
