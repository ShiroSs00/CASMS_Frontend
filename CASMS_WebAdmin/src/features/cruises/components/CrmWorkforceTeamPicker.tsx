import { useMemo, useRef, useState } from 'react'
import { ApiError } from '@/shared/api'
import { mutationOutcomeUnknown } from '@/shared/lib/mutation-outcome'
import { Badge, Button, DataTable, Empty, Field, Modal, Notice } from '@/shared/ui'
import { supplierWorkforceApi } from '../api/supplier-workforce-api'
import {
  classifyTeamOption,
  collectTeamBlockers,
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

type AvailabilityFilter = 'ALL' | 'OPERATIONAL' | 'PLANNING'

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

export function CrmWorkforceTeamPicker({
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
  const [search, setSearch] = useState('')
  const [availability, setAvailability] = useState<AvailabilityFilter>('ALL')
  const [busyKey, setBusyKey] = useState('')
  const [error, setError] = useState('')
  const [uncertain, setUncertain] = useState(false)
  const [cancelTarget, setCancelTarget] = useState<AssignmentDetail | null>(null)
  const [selectedOfferingId, setSelectedOfferingId] = useState('')
  const [selectedMemberIds, setSelectedMemberIds] = useState<string[]>([])
  const lock = useRef(false)

  const activeAssignments = useMemo(
    () => assignments.filter(item => item.status !== 'CANCELLED'),
    [assignments],
  )
  const assignedTeamIds = useMemo(
    () => new Set(activeAssignments.map(item => item.teamId).filter((id): id is string => Boolean(id))),
    [activeAssignments],
  )

  const normalizedSearch = search.trim().toLocaleLowerCase('vi')
  const filteredTeams = useMemo(
    () =>
      teams.filter(team => {
        if (!isTeamSelectableInContext(team, allowPlanningContext) || assignedTeamIds.has(team.teamId)) return false
        const category = classifyTeamOption(team)
        if (availability === 'OPERATIONAL' && category !== 'OPERATIONAL') return false
        if (availability === 'PLANNING' && category !== 'PLANNING') return false
        if (!normalizedSearch) return true
        const roleText = Object.keys(team.roleCounts).map(roleLabel).join(' ')
        return `${team.teamName} ${team.teamCode} ${team.supplierName} ${team.teamType} ${roleText}`
          .toLocaleLowerCase('vi')
          .includes(normalizedSearch)
      }),
    [teams, availability, normalizedSearch, allowPlanningContext, assignedTeamIds],
  )

  const teamSummary = useMemo(
    () => summarizeWorkforceTeams(teams, assignedTeamIds, allowPlanningContext),
    [teams, assignedTeamIds, allowPlanningContext],
  )
  const operationalCount = teamSummary.operationalEligibleCount
  const planningCount = teamSummary.planningEligibleCount
  const selectableCount = teamSummary.eligibleCount

  const filteredUnavailableTeams = useMemo(
    () =>
      teamSummary.unavailableTeams.filter(team => {
        if (!normalizedSearch) return true
        const roleText = Object.keys(team.roleCounts).map(roleLabel).join(' ')
        const blockerText = collectTeamBlockers(team, allowPlanningContext).map(formatWorkforceBlocker).join(' ')
        return `${team.teamName} ${team.teamCode} ${team.supplierName} ${team.teamType} ${roleText} ${blockerText}`
          .toLocaleLowerCase('vi')
          .includes(normalizedSearch)
      }),
    [teamSummary.unavailableTeams, normalizedSearch, allowPlanningContext],
  )

  const shipTeams = useMemo(() => filteredTeams.filter(team => !isHousekeepingTeam(team)), [filteredTeams])
  const housekeepingTeams = useMemo(() => filteredTeams.filter(team => isHousekeepingTeam(team)), [filteredTeams])

  const selectedOffering = useMemo(
    () => offerings.find(item => item.offeringId === selectedOfferingId) ?? null,
    [offerings, selectedOfferingId],
  )

  async function assignTeam(team: TeamOption) {
    const canSelect = isTeamSelectableInContext(team, allowPlanningContext)
    if (!editable || lock.current || refreshing || uncertain || !canSelect) return
    lock.current = true
    setBusyKey(`team:${team.teamId}`)
    setError('')
    try {
      const usePlanning = shouldUsePlanningEstimate(team)
      await supplierWorkforceApi.selectTeam(cruiseId, {
        teamId: team.teamId,
        expectedTeamRevision: team.revision,
        ...(usePlanning ? { allowPlanningEstimate: true } : {}),
      })
      onMutated()
    } catch (cause) {
      if (mutationOutcomeUnknown(cause)) setUncertain(true)
      setError(workforceMutationMessage(cause, 'Chưa phân công được đội nhân lực.'))
      if (cause instanceof ApiError && (cause.status === 409 || cause.code === 'WORKFORCE_TEAM_REVISION_STALE')) onMutated()
    } finally {
      lock.current = false
      setBusyKey('')
    }
  }

  async function confirmCancelAssignment() {
    if (!cancelTarget || !editable || lock.current || refreshing || uncertain) return
    lock.current = true
    setBusyKey(`cancel:${cancelTarget.assignmentId}`)
    setError('')
    try {
      await supplierWorkforceApi.cancelAssignment(cruiseId, cancelTarget.assignmentId)
      setCancelTarget(null)
      onMutated()
    } catch (cause) {
      if (mutationOutcomeUnknown(cause)) setUncertain(true)
      setError(workforceMutationMessage(cause, 'Chưa hủy được phân công nhân lực.'))
    } finally {
      lock.current = false
      setBusyKey('')
    }
  }

  async function assignIndividualMembers() {
    if (!editable || !selectedOffering || selectedMemberIds.length === 0 || lock.current || refreshing || uncertain) return
    lock.current = true
    setBusyKey(`offering:${selectedOffering.offeringId}`)
    setError('')
    try {
      await supplierWorkforceApi.selectIndividual(cruiseId, {
        offeringId: selectedOffering.offeringId,
        duty: selectedOffering.duty as WorkforceDuty,
        memberIds: selectedMemberIds,
      })
      setSelectedMemberIds([])
      setSelectedOfferingId('')
      onMutated()
    } catch (cause) {
      if (mutationOutcomeUnknown(cause)) setUncertain(true)
      setError(workforceMutationMessage(cause, 'Chưa phân công được nhân sự thuê ngoài.'))
      if (cause instanceof ApiError && cause.status === 409) onMutated()
    } finally {
      lock.current = false
      setBusyKey('')
    }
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
                    Nhà cung ứng: <strong>{team.supplierName}</strong> · Loại đội: {team.teamType} · Phạm vi: {trafficScopeLabel(team.trafficScope)}
                  </p>
                  <p className={styles.muted}>
                    Quân số dự kiến: <strong>{team.plannedHeadcount}</strong> người · Nhân sự thực tế:{' '}
                    <strong>{team.actualRosterCount}</strong> người
                    {team.actualRosterCount === 0
                      ? ' (chưa có danh sách nhân sự thực tế)'
                      : ` · Hợp lệ chứng chỉ: ${validCredentialCount}/${team.members.length}`}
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
      {error && (
        <Notice title="Chưa cập nhật được đội nhân lực" tone="error">
          <p>{error}</p>
          {uncertain && (
            <Button
              tone="secondary"
              size="compact"
              autoWidth
              onClick={() => {
                setUncertain(false)
                setError('')
                onMutated()
              }}
            >
              Tải lại trạng thái từ máy chủ
            </Button>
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
                      {item.teamRevisionSnapshot != null ? ` · rev ${item.teamRevisionSnapshot}` : ''}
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

      <div className={styles.readinessSummary} aria-label="Tóm tắt khả năng đáp ứng đội nhân lực">
        <div className={styles.readinessStat}>
          <span>Tổng đội máy chủ trả về</span>
          <strong>{teamSummary.totalCount}</strong>
        </div>
        <div className={styles.readinessStat}>
          <span>Đủ điều kiện chọn</span>
          <strong>{selectableCount}</strong>
        </div>
        <div className={styles.readinessStat}>
          <span>Đội chưa đủ điều kiện (chỉ xem)</span>
          <strong>{teamSummary.blockedTeamCount} đội</strong>
        </div>
        {teamSummary.distinctBlockerCount > 0 && (
          <div className={styles.readinessStat}>
            <span>Số nhóm nguyên nhân chặn</span>
            <strong>{teamSummary.distinctBlockerCount} nguyên nhân</strong>
          </div>
        )}
        {allowPlanningContext && (
          <div className={styles.readinessStat}>
            <span>Chế độ danh sách</span>
            <strong>Vận hành ({operationalCount}) · Dự toán ({planningCount})</strong>
          </div>
        )}
      </div>

      {teamSummary.totalCount === 0 ? (
        <Empty title="Chưa có đội nhân lực thuê ngoài nào từ máy chủ">
          <p>Máy chủ chưa trả về đội nhân lực thuê ngoài trong phạm vi của chuyến này. Liên hệ Quản lý vận hành hoặc bộ phận cung ứng để kiểm tra danh mục đội.</p>
        </Empty>
      ) : selectableCount === 0 && teamSummary.unavailableTeams.length > 0 ? (
        <Notice title={`Có ${teamSummary.totalCount} đội từ máy chủ nhưng chưa có đội nào đủ điều kiện chọn`} tone="warning">
          <p>
            Tổng cộng <strong>{teamSummary.blockedTeamCount} đội</strong> chưa đủ điều kiện, phân bổ theo{' '}
            <strong>{teamSummary.distinctBlockerCount} nguyên nhân chặn riêng biệt</strong> từ máy chủ. Xem danh sách
            đội chưa đủ điều kiện bên dưới ở chế độ chỉ đọc để đối chiếu lý do cụ thể cho từng đội.
          </p>
          {teamSummary.topBlockers.length > 0 && (
            <>
              <ul className={styles.unavailableReasons}>
                {teamSummary.topBlockers.map(item => (
                  <li key={item.reason}>
                    <strong>{item.count}/{teamSummary.blockedTeamCount} đội bị chặn bởi lý do này:</strong> {item.reason}
                  </li>
                ))}
              </ul>
              <p className={styles.blockerOverlapNote}>
                Lưu ý: Một đội có thể đồng thời vướng nhiều điều kiện chặn, nên số đội ghi nhận theo từng nguyên nhân không cộng dồn thành tổng số đội.
              </p>
            </>
          )}
        </Notice>
      ) : null}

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
        <div className={styles.filterGroup} role="group" aria-label="Lọc theo phân loại sẵn sàng">
          {([
            ['ALL', `Phù hợp với chuyến (${selectableCount})`],
            ['OPERATIONAL', `Đủ điều kiện vận hành (${operationalCount})`],
            ['PLANNING', `Phục vụ lập dự toán (${planningCount})`],
          ] as const).filter(([key]) => key !== 'PLANNING' || allowPlanningContext).map(([key, label]) => (
            <Button
              key={key}
              size="compact"
              autoWidth
              tone={availability === key ? 'primary' : 'secondary'}
              onClick={() => setAvailability(key)}
            >
              {label}
            </Button>
          ))}
        </div>
      </div>

      <div className={styles.teamGroup}>
        <div className={styles.groupHeader}>
          <h3>Đội vận hành tàu ({shipTeams.length})</h3>
          <span className={styles.muted}>Chi phí ước tính do máy chủ tính theo đơn vị hợp đồng của từng đội.</span>
        </div>
        {renderTeamList(shipTeams, 'Chưa có đội vận hành tàu phù hợp với nhu cầu và giai đoạn của chuyến.')}
      </div>

      <div className={styles.teamGroup}>
        <div className={styles.groupHeader}>
          <h3>Đội buồng phòng ({housekeepingTeams.length})</h3>
        </div>
        {renderTeamList(housekeepingTeams, 'Chưa có đội buồng phòng phù hợp với nhu cầu và giai đoạn của chuyến.')}
      </div>

      {teamSummary.unavailableTeams.length > 0 && (
        <details
          className={styles.unavailableDetails}
          open={selectableCount === 0}
        >
          <summary className={styles.unavailableSummary}>
            <span>
              Đội chưa đủ điều kiện chọn — Chỉ xem ({filteredUnavailableTeams.length}
              {filteredUnavailableTeams.length !== teamSummary.unavailableTeams.length ? ` / ${teamSummary.unavailableTeams.length}` : ''})
            </span>
            <span className={styles.muted}>Không thể chọn hoặc đưa vào yêu cầu bàn giao</span>
          </summary>
          {filteredUnavailableTeams.length === 0 ? (
            <p className={styles.muted}>Không có đội bị loại nào khớp từ khóa tìm kiếm hiện tại.</p>
          ) : (
            <div className={styles.teamList} aria-label="Danh sách đội nhân lực chưa đủ điều kiện chọn">
              {filteredUnavailableTeams.map(team => {
                const blockers = collectTeamBlockers(team, allowPlanningContext)
                const isEstimate = team.dataOrigin.toUpperCase() === 'ESTIMATE'
                const teamRoleLabel = isHousekeepingTeam(team) ? 'Buồng phòng' : 'Vận hành tàu'
                return (
                  <article key={team.teamId} className={styles.unavailableCard} aria-label={`${team.teamName} — Không đủ điều kiện chọn`}>
                    <div className={styles.teamHead}>
                      <div>
                        <strong>{team.teamName}</strong>
                        <span className={styles.teamCode}>
                          {team.teamCode} · {team.supplierName} · {teamRoleLabel}
                          {team.trafficScope ? ` · ${trafficScopeLabel(team.trafficScope)}` : ''}
                        </span>
                      </div>
                      <div className={styles.teamBadges}>
                        <Badge label="Không đủ điều kiện chọn" tone="warning" />
                        <Badge label={isEstimate ? 'Dự toán (ESTIMATE)' : 'Vận hành thực tế'} tone="neutral" />
                      </div>
                    </div>
                    <p className={styles.muted}>
                      Khách: {team.minPassengers}–{team.maxPassengers}
                      {team.maxCabins != null ? ` · Tối đa ${team.maxCabins} cabin` : ''}
                      {' · '}{team.minTripDays}–{team.maxTripDays} ngày
                      {' · '}Quân số kế hoạch/thực tế: {team.plannedHeadcount}/{team.actualRosterCount}
                    </p>
                    <ul className={styles.unavailableReasons} aria-label={`Lý do không đủ điều kiện của ${team.teamName}`}>
                      {blockers.length > 0 ? (
                        blockers.map(code => (
                          <li key={code}>{formatWorkforceBlocker(code)}</li>
                        ))
                      ) : (
                        <li>Đội chưa đáp ứng điều kiện sẵn sàng trong bối cảnh hiện tại của chuyến.</li>
                      )}
                    </ul>
                  </article>
                )
              })}
            </div>
          )}
        </details>
      )}

      {editable && offerings.length > 0 && (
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
                {offerings.map(off => (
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
