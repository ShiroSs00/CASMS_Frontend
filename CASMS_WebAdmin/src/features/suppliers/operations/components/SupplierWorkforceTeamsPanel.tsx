import { useSupplierReferenceOptions } from '../model/useSupplierReferenceOptions'
import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import { useSessionAccess } from '@/shared/auth'
import { mutationOutcomeUnknown } from '@/shared/lib/mutation-outcome'
import { Badge, Button, DataTable, Empty, Field, Loading, Modal, Notice, Panel } from '@/shared/ui'
import {
  formatMoney,
  formatSupplierV3Error,
  WORKFORCE_POSITION_LABELS, MEMBER_STATUS_LABELS,
  type SupplierCapability,
  type SupplierOfferingDto,
  type SupplierWorkforceMemberDto,
} from '../model/supplier-v3'
import { supplierV3Api, type ReferenceOption, type ShipReference } from '../api/supplier-v3-api'
import {
  workforceTeamApi,
  type TeamPricingUnit,
  type WorkforceTeam,
  type WorkforceTeamInput,
} from '../api/workforce-team-api'
import {
  entriesToRoleCounts,
  formatRoleCountsSummary,
  positionCodeLabel,
  roleCountsToEntries,
  type RoleCountEntry,
} from '../model/role-counts'
import { RoleCountsEditor } from './RoleCountsEditor'
import styles from './SupplierOperations.module.css'

const statusMeta: Record<string, { label: string; tone: 'success' | 'warning' | 'neutral' | 'error' }> = {
  ACTIVE: { label: 'Đang áp dụng', tone: 'success' },
  DRAFT: { label: 'Bản nháp', tone: 'warning' },
  ESTIMATE: { label: 'Ước tính', tone: 'neutral' },
  RETIRED: { label: 'Ngừng áp dụng', tone: 'error' },
}

const pricingUnitLabels: Record<TeamPricingUnit, string> = {
  TEAM_TRIP: 'Trọn đội / chuyến',
  TEAM_DAY: 'Trọn đội / ngày',
  PERSON_TRIP: 'Theo người / chuyến',
  PERSON_DAY: 'Theo người / ngày',
}

const teamTypeLabels: Record<string, string> = {
  SHIP_CREW: 'Đội vận hành tàu',
  HOUSEKEEPING: 'Đội buồng phòng',
}

const trafficScopeLabels: Record<string, string> = {
  DOMESTIC: 'Nội địa',
  INTERNATIONAL: 'Quốc tế',
  ALL: 'Tất cả tuyến',
}

type RosterPhase = 'IDLE' | 'SUBMITTING' | 'UNCERTAIN' | 'RECONCILING' | 'CONFIRMED' | 'CONFLICT'

type RosterMutationIntent = {
  actorId: string
  supplierId: string
  teamId: string
  expectedRevision: number
  intendedMemberIds: string[]
  originalMemberIds: string[]
  expectedStatus: string
}

function canonicalMemberIds(ids: readonly string[]): string[] {
  return [...new Set(ids)].sort()
}

function sameIdSet(a: readonly string[], b: readonly string[]): boolean {
  if (a.length !== b.length) return false
  return a.every((id, idx) => id === b[idx])
}

export function SupplierWorkforceTeamsPanel({
  supplierId,
  workforceMembers,
  capabilities,
  canUpdate,
  onChanged,
}: {
  supplierId: string
  capabilities: readonly SupplierCapability[]
  workforceMembers: SupplierWorkforceMemberDto[]
  canUpdate: boolean
  onChanged?: () => void
}) {
  const access = useSessionAccess()
  const actorId = access.userId?.trim() ?? ''
  const references=useSupplierReferenceOptions()
  const defaultTeamType=capabilities.includes('CREW_SUPPLY')?'SHIP_CREW':'HOUSEKEEPING'
  const [teams, setTeams] = useState<WorkforceTeam[]>([])
  const [offerings, setOfferings] = useState<Array<SupplierOfferingDto & { contractNumber?: string }>>([])
  const [ships, setShips] = useState<ShipReference[]>([])
  const [shipTypes, setShipTypes] = useState<ReferenceOption[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [catalogWarning, setCatalogWarning] = useState<string | null>(null)
  const [busyId, setBusyId] = useState('')
  const [actionError, setActionError] = useState<string | null>(null)
  const [actionSuccess, setActionSuccess] = useState<string | null>(null)
  const [tick, setTick] = useState(0)

  const [editorTarget, setEditorTarget] = useState<WorkforceTeam | 'new' | null>(null)
  const [rosterTarget, setRosterTarget] = useState<WorkforceTeam | null>(null)
  const [selectedMembers, setSelectedMembers] = useState<string[]>([])
  const [rosterPhase, setRosterPhase] = useState<RosterPhase>('IDLE')
  const [rosterError, setRosterError] = useState<string | null>(null)
  const [pendingRosterIntent, setPendingRosterIntent] = useState<RosterMutationIntent | null>(null)
  const [conflictCanonicalTeam, setConflictCanonicalTeam] = useState<WorkforceTeam | null>(null)
  const lock = useRef(false)

  const rosterLocked =
    rosterPhase === 'SUBMITTING'
    || rosterPhase === 'UNCERTAIN'
    || rosterPhase === 'RECONCILING'
    || rosterPhase === 'CONFLICT'
  const teamHasPendingRoster = (teamId: string) =>
    rosterLocked && pendingRosterIntent?.teamId === teamId && pendingRosterIntent.supplierId === supplierId

  const [form, setForm] = useState({
    teamCode: '',
    teamName: '',
    teamType: defaultTeamType,
    offeringId: '',
    shipId: '',
    shipTypeId: '',
    trafficScope: 'DOMESTIC',
    minPassengers: '1',
    maxPassengers: '100',
    maxCabins: '',
    minTripDays: '1',
    maxTripDays: '7',
    plannedHeadcount: '1',
    pricingUnit: 'TEAM_TRIP' as TeamPricingUnit,
    referenceUnitCostVnd: '',
    costComponent: 'ALL_IN',
    evidence: '',
  })
  const [roleEntries, setRoleEntries] = useState<RoleCountEntry[]>([{ positionCode: 'CAPTAIN', count: '1' }])

  const positions=form.teamType==='HOUSEKEEPING'?references.data?.housekeepingPositions??[]:references.data?.crewPositions??[]
  const compatibleOfferings=offerings.filter(o=>o.workforcePosition && positions.includes(o.workforcePosition) && !o.areaId)
  const teamSupported=(type:string)=>type==='HOUSEKEEPING'?capabilities.includes('HOUSEKEEPING_CREW'):capabilities.includes('CREW_SUPPLY')

  const reload = useCallback(() => {
    setLoading(true)
    setError(null)
    setTick(t => t + 1)
  }, [])

  useEffect(() => {
    const controller = new AbortController()
    void Promise.allSettled([
      workforceTeamApi.list(supplierId, controller.signal),
      supplierV3Api.listAllOfferings(supplierId, controller.signal),
      supplierV3Api.listShips(controller.signal),
      supplierV3Api.listShipTypeOptions(controller.signal),
    ]).then(([teamsRes, offRes, shipRes, typeRes]) => {
      if (controller.signal.aborted) return
      if (teamsRes.status === 'rejected') {
        setError(formatSupplierV3Error(teamsRes.reason, 'Không thể tải danh sách đội nhân lực.'))
        setLoading(false)
        return
      }
      setTeams(teamsRes.value)
      const failedCatalogs: string[] = []
      if (offRes.status === 'fulfilled') setOfferings(offRes.value)
      else failedCatalogs.push('phạm vi hợp đồng')
      if (shipRes.status === 'fulfilled') setShips(shipRes.value)
      else failedCatalogs.push('tàu')
      if (typeRes.status === 'fulfilled') setShipTypes(typeRes.value)
      else failedCatalogs.push('loại tàu')
      setCatalogWarning(
        failedCatalogs.length > 0
          ? `Chưa tải được danh mục tham chiếu (${failedCatalogs.join(', ')}). Tải lại trước khi chọn phạm vi áp dụng.`
          : null,
      )
      setError(null)
      setLoading(false)
    })
    return () => controller.abort()
  }, [supplierId, tick])

  function openNew() {
    setActionError(null)
    setActionSuccess(null)
    setForm({
      teamCode: '',
      teamName: '',
      teamType: defaultTeamType,
      offeringId: '',
      shipId: '',
      shipTypeId: '',
      trafficScope: 'DOMESTIC',
      minPassengers: '1',
      maxPassengers: '100',
      maxCabins: '',
      minTripDays: '1',
      maxTripDays: '7',
      plannedHeadcount: '1',
      pricingUnit: 'TEAM_TRIP',
      referenceUnitCostVnd: '',
      costComponent: 'ALL_IN',
      evidence: '',
    })
    setRoleEntries([{ positionCode: defaultTeamType==='HOUSEKEEPING'?'HOUSEKEEPING':'CAPTAIN', count: '1' }])
    setEditorTarget('new')
  }

  function openEdit(team: WorkforceTeam) {
    setActionError(null)
    setActionSuccess(null)
    setForm({
      teamCode: team.teamCode,
      teamName: team.teamName,
      teamType: team.teamType,
      offeringId: team.offeringId ?? '',
      shipId: team.shipId ?? '',
      shipTypeId: team.shipTypeId ?? '',
      trafficScope: team.trafficScope,
      minPassengers: String(team.minPassengers),
      maxPassengers: String(team.maxPassengers),
      maxCabins: team.maxCabins == null ? '' : String(team.maxCabins),
      minTripDays: String(team.minTripDays),
      maxTripDays: String(team.maxTripDays),
      plannedHeadcount: String(team.plannedHeadcount),
      pricingUnit: (team.pricingUnit in pricingUnitLabels ? team.pricingUnit : 'TEAM_TRIP') as TeamPricingUnit,
      referenceUnitCostVnd: String(team.referenceUnitCostVnd),
      costComponent: team.costComponent ?? 'ALL_IN',
      evidence: team.evidence ?? '',
    })
    setRoleEntries(roleCountsToEntries(team.roleCounts))
    setEditorTarget(team)
  }

  async function saveTeam(event: FormEvent) {
    event.preventDefault()
    if (!canUpdate || lock.current) return
    const parsedRoles = entriesToRoleCounts(roleEntries)
    if (!parsedRoles) {
      setActionError('Định biên chức danh cần có ít nhất một chức danh với số lượng nguyên dương.')
      return
    }
    if (!references.data || !teamSupported(form.teamType) || Object.keys(parsedRoles).some(code=>!positions.includes(code)) || form.offeringId && !compatibleOfferings.some(o=>o.offeringId===form.offeringId)) { setActionError('Chọn loại đội, chức danh và phạm vi hợp đồng phù hợp với năng lực nhà cung ứng. Giá trị cũ được giữ để đối chiếu.'); return }
    if (form.teamType === 'SHIP_CREW' && parsedRoles.CAPTAIN !== 1) {
      setActionError('Đội vận hành tàu bắt buộc có đúng 1 thuyền trưởng.')
      return
    }
    if (!form.teamName.trim() || !form.evidence.trim() || !form.referenceUnitCostVnd.trim()) {
      setActionError('Vui lòng nhập đầy đủ tên đội, đơn giá tham chiếu và căn cứ xác minh.')
      return
    }
    const maxCabinsText = form.maxCabins.trim()
    let parsedMaxCabins: number | null = null
    if (maxCabinsText) {
      if (!/^\d+$/.test(maxCabinsText)) {
        setActionError('Số cabin tối đa phải là số nguyên dương.')
        return
      }
      const value = Number(maxCabinsText)
      if (!Number.isSafeInteger(value) || value <= 0) {
        setActionError('Số cabin tối đa phải là số nguyên dương.')
        return
      }
      parsedMaxCabins = value
    }

    const body: WorkforceTeamInput = {
      teamCode: form.teamCode.trim() || null,
      teamName: form.teamName.trim(),
      teamType: form.teamType,
      offeringId: form.offeringId || null,
      shipId: form.shipId || null,
      shipTypeId: form.shipTypeId || null,
      trafficScope: form.trafficScope,
      minPassengers: Number(form.minPassengers),
      maxPassengers: Number(form.maxPassengers),
      maxCabins: parsedMaxCabins,
      minTripDays: Number(form.minTripDays),
      maxTripDays: Number(form.maxTripDays),
      plannedHeadcount: Number(form.plannedHeadcount),
      roleCounts: parsedRoles,
      pricingUnit: form.pricingUnit,
      referenceUnitCostVnd: form.referenceUnitCostVnd.trim(),
      costComponent: form.costComponent,
      evidence: form.evidence.trim(),
      ...(editorTarget && editorTarget !== 'new' ? { expectedRevision: editorTarget.revision } : {}),
    }

    lock.current = true
    setBusyId('save')
    setActionError(null)
    try {
      if (editorTarget === 'new') {
        await workforceTeamApi.create(supplierId, body)
        setActionSuccess('Đã tạo đội nhân lực nháp.')
      } else if (editorTarget) {
        await workforceTeamApi.update(supplierId, editorTarget.teamId, body)
        setActionSuccess('Đã cập nhật đội nhân lực.')
      }
      setEditorTarget(null)
      reload()
      onChanged?.()
    } catch (err) {
      setActionError(formatSupplierV3Error(err, 'Không thể lưu đội nhân lực.'))
    } finally {
      lock.current = false
      setBusyId('')
    }
  }

  function resetRosterModalState() {
    setRosterTarget(null)
    setRosterPhase('IDLE')
    setRosterError(null)
    setPendingRosterIntent(null)
    setConflictCanonicalTeam(null)
  }

  function applyCanonicalRosterResult(canonical: WorkforceTeam, intent: RosterMutationIntent) {
    if (canonical.supplierId !== intent.supplierId || canonical.teamId !== intent.teamId) {
      setRosterPhase('UNCERTAIN')
      setRosterError('Dữ liệu đội nhân lực trả về không khớp phạm vi đang chỉnh sửa. Hãy đối chiếu lại.')
      return
    }
    const canonicalIds = canonicalMemberIds(canonical.members.map(m => m.memberId))
    if (
      canonical.revision === intent.expectedRevision + 1
      && canonical.status === intent.expectedStatus
      && sameIdSet(canonicalIds, intent.intendedMemberIds)
    ) {
      setActionSuccess('Đã đối chiếu và xác nhận danh sách thành viên đội trên máy chủ.')
      resetRosterModalState()
      reload()
      onChanged?.()
      return
    }
    if (
      canonical.revision === intent.expectedRevision
      && canonical.status === intent.expectedStatus
      && sameIdSet(canonicalIds, intent.originalMemberIds)
    ) {
      setRosterPhase('UNCERTAIN')
      setRosterError('Chưa xác nhận được cập nhật trên máy chủ. Đối chiếu lại trạng thái trước khi thao tác tiếp.')
      return
    }
    setConflictCanonicalTeam(canonical)
    setRosterPhase('CONFLICT')
    setRosterError(
      canonical.status !== intent.expectedStatus
        ? 'Trạng thái áp dụng của đội đã thay đổi trên máy chủ. Hãy dùng dữ liệu hiện hành hoặc đối chiếu lại.'
        : 'Danh sách thành viên của đội đã được cập nhật từ nơi khác. Hãy chọn dùng danh sách hiện hành hoặc đối chiếu lại.',
    )
    reload()
  }

  async function reconcileRoster() {
    if (!pendingRosterIntent || lock.current) return
    if (pendingRosterIntent.supplierId !== supplierId || pendingRosterIntent.actorId !== actorId) {
      resetRosterModalState()
      return
    }
    lock.current = true
    setBusyId('roster-reconcile')
    setRosterPhase('RECONCILING')
    setRosterError(null)
    try {
      const canonical = await workforceTeamApi.get(supplierId, pendingRosterIntent.teamId)
      applyCanonicalRosterResult(canonical, pendingRosterIntent)
    } catch {
      setRosterPhase('UNCERTAIN')
      setRosterError('Kết nối gián đoạn nên chưa đối chiếu được danh sách thành viên hiện hành. Vui lòng bấm Đối chiếu trạng thái.')
    } finally {
      lock.current = false
      setBusyId('')
    }
  }

  function adoptCanonicalRoster() {
    if (!conflictCanonicalTeam || lock.current) return
    setRosterTarget(conflictCanonicalTeam)
    setSelectedMembers(conflictCanonicalTeam.members.map(m => m.memberId))
    setConflictCanonicalTeam(null)
    setPendingRosterIntent(null)
    setRosterPhase('IDLE')
    setRosterError(null)
  }

  async function saveRoster() {
    if (!rosterTarget || !canUpdate || !actorId || lock.current || rosterLocked) return
    const supported=rosterTarget.teamType==='HOUSEKEEPING'?references.data?.housekeepingPositions??[]:references.data?.crewPositions??[]
    if (!references.data || selectedMembers.some(id=>!supported.includes(workforceMembers.find(m=>m.memberId===id)?.positionCode??''))) {
      setRosterError('Có thành viên không phù hợp loại đội. Giữ nguyên danh sách hiện tại và đối chiếu trước khi lưu.')
      return
    }
    const intendedIds = canonicalMemberIds(selectedMembers)
    const originalIds = canonicalMemberIds(rosterTarget.members.map(m => m.memberId))
    const intent: RosterMutationIntent = {
      actorId,
      supplierId,
      teamId: rosterTarget.teamId,
      expectedRevision: rosterTarget.revision,
      intendedMemberIds: intendedIds,
      originalMemberIds: originalIds,
      expectedStatus: rosterTarget.status,
    }
    lock.current = true
    setBusyId('roster')
    setRosterPhase('SUBMITTING')
    setRosterError(null)
    setActionError(null)
    setPendingRosterIntent(intent)
    try {
      const updated = await workforceTeamApi.replaceMembers(supplierId, intent.teamId, intendedIds, intent.expectedRevision)
      const updatedIds = canonicalMemberIds(updated.members.map(m => m.memberId))
      const responseVerified =
        updated.teamId === intent.teamId
        && updated.supplierId === intent.supplierId
        && updated.revision === intent.expectedRevision + 1
        && updated.status === intent.expectedStatus
        && sameIdSet(updatedIds, intent.intendedMemberIds)
      if (!responseVerified) {
        setRosterPhase('UNCERTAIN')
        try {
          const canonical = await workforceTeamApi.get(supplierId, intent.teamId)
          applyCanonicalRosterResult(canonical, intent)
        } catch {
          setRosterPhase('UNCERTAIN')
          setRosterError('Phản hồi máy chủ chưa đủ căn cứ xác nhận và chưa đọc lại được trạng thái hiện hành. Vui lòng bấm Đối chiếu trạng thái.')
        }
        return
      }
      setActionSuccess('Đã cập nhật danh sách thành viên đội.')
      resetRosterModalState()
      reload()
      onChanged?.()
    } catch (err) {
      if (mutationOutcomeUnknown(err)) {
        setRosterPhase('UNCERTAIN')
        try {
          const canonical = await workforceTeamApi.get(supplierId, intent.teamId)
          applyCanonicalRosterResult(canonical, intent)
        } catch {
          setRosterPhase('UNCERTAIN')
          setRosterError('Kết nối gián đoạn nên chưa xác nhận được kết quả lưu thành viên. Vui lòng bấm Đối chiếu trạng thái trước khi thao tác tiếp.')
        }
        return
      }
      setPendingRosterIntent(null)
      setRosterPhase('IDLE')
      const message = formatSupplierV3Error(err, 'Không thể cập nhật thành viên đội.')
      setRosterError(message)
      setActionError(message)
    } finally {
      lock.current = false
      setBusyId('')
    }
  }

  async function handleLifecycle(team: WorkforceTeam, action: 'activate' | 'retire') {
    if (!canUpdate || lock.current || teamHasPendingRoster(team.teamId)) return
    lock.current = true
    setBusyId(`${action}:${team.teamId}`)
    setActionError(null)
    setActionSuccess(null)
    try {
      if (action === 'activate') {
        await workforceTeamApi.activate(supplierId, team.teamId, team.revision)
        setActionSuccess(`Đã kích hoạt đội ${team.teamCode}.`)
      } else {
        await workforceTeamApi.retire(supplierId, team.teamId)
        setActionSuccess(`Đã ngừng áp dụng đội ${team.teamCode}.`)
      }
      reload()
      onChanged?.()
    } catch (err) {
      setActionError(formatSupplierV3Error(err, 'Không thể cập nhật trạng thái đội nhân lực.'))
    } finally {
      lock.current = false
      setBusyId('')
    }
  }

  return (
    <Panel title="Đội nhân lực cung ứng">
      <div className={styles.stack}>
        <div className={styles.rowBetween}>
          <p className={styles.muted}>
            Quản lý đội vận hành tàu và đội buồng phòng theo đơn giá trọn gói hoặc theo ngày. Đội đang áp dụng không thể sửa trực tiếp.
          </p>
          {canUpdate && (
            <Button size="compact" autoWidth onClick={openNew}>
              Tạo đội nhân lực
            </Button>
          )}
        </div>

        {actionSuccess && <Notice title="Đã cập nhật" tone="success">{actionSuccess}</Notice>}
        {actionError && <Notice title="Chưa hoàn tất thao tác" tone="error">{actionError}</Notice>}
        {catalogWarning && <Notice title="Thiếu danh mục tham chiếu" tone="warning">{catalogWarning}</Notice>}

        {loading ? (
          <Loading label="Đang tải danh sách đội nhân lực…" />
        ) : error ? (
          <Notice title="Chưa tải được đội nhân lực" tone="error">
            <p>{error}</p>
            <Button tone="secondary" size="compact" autoWidth onClick={reload}>Thử lại</Button>
          </Notice>
        ) : teams.length === 0 ? (
          <Empty title="Chưa có đội nhân lực nào cho nhà cung cấp này" />
        ) : (
          <DataTable
            label="Danh sách đội nhân lực"
            headers={['Đội', 'Loại & Phạm vi', 'Số người theo gói', 'Đơn giá', 'Trạng thái', 'Thao tác']}
            numericColumns={[2, 3]}
          >
            {teams.map(team => {
              const meta = statusMeta[team.status] ?? { label: team.status, tone: 'neutral' as const }
              const mutable = canUpdate && (team.status === 'DRAFT' || team.status === 'ESTIMATE')
              return (
                <tr key={team.teamId}>
                  <th scope="row">
                    <div>{team.teamName}</div>
                    <div className={styles.muted}>{team.teamCode} · Phiên bản {team.revision}</div>
                  </th>
                  <td>
                    <div>{teamTypeLabels[team.teamType] ?? team.teamType}</div>
                    <div className={styles.muted}>
                      {trafficScopeLabels[team.trafficScope] ?? team.trafficScope} · {team.minPassengers}–{team.maxPassengers} khách · {team.minTripDays}–{team.maxTripDays} ngày
                    </div>
                  </td>
                  <td>
                    <div>{team.plannedHeadcount} người theo gói</div>
                    {team.members.length > 0 && <div className={styles.muted}>{team.members.length} hồ sơ thành viên được ghi nhận</div>}
                    <div className={styles.muted}>{formatRoleCountsSummary(team.roleCounts)}</div>
                  </td>
                  <td>
                    <div>{formatMoney(team.offeringUnitCostVnd ?? team.referenceUnitCostVnd, 'VND')}</div>
                    <div className={styles.muted}>{pricingUnitLabels[team.pricingUnit as TeamPricingUnit] ?? team.pricingUnit}</div>
                  </td>
                  <td><Badge label={meta.label} tone={meta.tone} /></td>
                  <td>
                    <div className={styles.actions}>
                      {mutable && (
                        <>
                          <Button tone="text" size="compact" autoWidth disabled={teamHasPendingRoster(team.teamId)} onClick={() => openEdit(team)}>Sửa</Button>
                          <Button
                            tone="text"
                            size="compact"
                            autoWidth
                            disabled={rosterLocked && !teamHasPendingRoster(team.teamId)}
                            onClick={() => {
                              if (teamHasPendingRoster(team.teamId) && pendingRosterIntent) {
                                setSelectedMembers(pendingRosterIntent.intendedMemberIds)
                                setRosterTarget(team)
                              } else {
                                setSelectedMembers(team.members.map(m => m.memberId))
                                setRosterTarget(team)
                                setRosterPhase('IDLE')
                                setRosterError(null)
                                setConflictCanonicalTeam(null)
                              }
                            }}
                          >
                            {teamHasPendingRoster(team.teamId) ? 'Đối chiếu thành viên' : 'Thành viên'}
                          </Button>
                          <Button
                            tone="secondary"
                            size="compact"
                            autoWidth
                            disabled={teamHasPendingRoster(team.teamId)}
                            busy={busyId === `activate:${team.teamId}`}
                            onClick={() => void handleLifecycle(team, 'activate')}
                          >
                            Kích hoạt
                          </Button>
                        </>
                      )}
                      {canUpdate && team.status === 'ACTIVE' && (
                        <Button
                          tone="text"
                          size="compact"
                          autoWidth
                          disabled={teamHasPendingRoster(team.teamId)}
                          busy={busyId === `retire:${team.teamId}`}
                          onClick={() => void handleLifecycle(team, 'retire')}
                        >
                          Ngừng áp dụng
                        </Button>
                      )}
                    </div>
                  </td>
                </tr>
              )
            })}
          </DataTable>
        )}
      </div>

      {editorTarget && (
        <Modal
          wide
          title={editorTarget === 'new' ? 'Tạo đội nhân lực mới' : `Chỉnh sửa đội ${editorTarget.teamCode}`}
          busy={busyId === 'save'}
          onClose={() => setEditorTarget(null)}
          footer={
            <>
              <Button tone="secondary" onClick={() => setEditorTarget(null)}>Hủy</Button>
              <Button type="submit" form="workforce-team-form" busy={busyId === 'save'}>Lưu đội</Button>
            </>
          }
        >
          <form id="workforce-team-form" className={styles.stack} onSubmit={e => void saveTeam(e)}>
            <div className={styles.formGrid}>
              <Field htmlFor="wt-code" label="Mã đội">
                <input id="wt-code" value={form.teamCode} onChange={e => setForm(f => ({ ...f, teamCode: e.target.value }))} />
              </Field>
              <Field htmlFor="wt-name" label="Tên đội *">
                <input id="wt-name" required value={form.teamName} onChange={e => setForm(f => ({ ...f, teamName: e.target.value }))} />
              </Field>
              <Field htmlFor="wt-type" label="Loại đội *">
                <select id="wt-type" value={form.teamType} onChange={e => setForm(f => ({ ...f, teamType: e.target.value }))}>
                  {capabilities.includes('CREW_SUPPLY')&&<option value="SHIP_CREW">Đội vận hành tàu</option>}
                  {capabilities.includes('HOUSEKEEPING_CREW')&&<option value="HOUSEKEEPING">Đội buồng phòng</option>}
                  {!teamSupported(form.teamType)&&<option value={form.teamType}>Loại đội hiện có không phù hợp năng lực</option>}
                </select>
              </Field>
              <Field htmlFor="wt-scope" label="Phạm vi tuyến *">
                <select id="wt-scope" value={form.trafficScope} onChange={e => setForm(f => ({ ...f, trafficScope: e.target.value }))}>
                  <option value="DOMESTIC">Nội địa</option>
                  <option value="INTERNATIONAL">Quốc tế</option>
                  <option value="ALL">Tất cả tuyến</option>
                </select>
              </Field>
              <Field htmlFor="wt-offering" label="Phạm vi hợp đồng cung ứng">
                <select id="wt-offering" value={form.offeringId} onChange={e => setForm(f => ({ ...f, offeringId: e.target.value }))}>
                  <option value="">Không gắn phạm vi hợp đồng</option>
                  {compatibleOfferings.map(off => (
                    <option key={off.offeringId} value={off.offeringId}>
                      {off.code} {off.contractNumber ? `(${off.contractNumber})` : ''} · {formatMoney(off.unitCost, off.currency)}
                    </option>
                  ))}
                  {form.offeringId && !compatibleOfferings.some(o => o.offeringId === form.offeringId) && (
                    <option value={form.offeringId}>Phạm vi hợp đồng đã chọn</option>
                  )}
                </select>
              </Field>
              <Field htmlFor="wt-ship" label="Áp dụng riêng cho tàu (tùy chọn)">
                <select id="wt-ship" value={form.shipId} onChange={e => setForm(f => ({ ...f, shipId: e.target.value }))}>
                  <option value="">Không giới hạn tàu cụ thể</option>
                  {ships.map(ship => (
                    <option key={ship.id} value={ship.id}>{ship.name} ({ship.code})</option>
                  ))}
                </select>
              </Field>
              <Field htmlFor="wt-shiptype" label="Áp dụng theo loại tàu (tùy chọn)">
                <select id="wt-shiptype" value={form.shipTypeId} onChange={e => setForm(f => ({ ...f, shipTypeId: e.target.value }))}>
                  <option value="">Không giới hạn loại tàu</option>
                  {shipTypes.map(type => (
                    <option key={type.id} value={type.id}>{type.label}</option>
                  ))}
                </select>
              </Field>
              <Field htmlFor="wt-unit" label="Đơn vị tính giá *">
                <select id="wt-unit" value={form.pricingUnit} onChange={e => setForm(f => ({ ...f, pricingUnit: e.target.value as TeamPricingUnit }))}>
                  {Object.entries(pricingUnitLabels).map(([k, label]) => (
                    <option key={k} value={k}>{label}</option>
                  ))}
                </select>
              </Field>
              <Field htmlFor="wt-cost" label="Đơn giá tham chiếu (VND) *">
                <input id="wt-cost" inputMode="decimal" required value={form.referenceUnitCostVnd} onChange={e => setForm(f => ({ ...f, referenceUnitCostVnd: e.target.value }))} />
              </Field>
              <Field htmlFor="wt-headcount" label="Quân số dự kiến *">
                <input id="wt-headcount" type="number" min={1} required value={form.plannedHeadcount} onChange={e => setForm(f => ({ ...f, plannedHeadcount: e.target.value }))} />
              </Field>
              <Field htmlFor="wt-min-pax" label="Khách tối thiểu *">
                <input id="wt-min-pax" type="number" min={0} required value={form.minPassengers} onChange={e => setForm(f => ({ ...f, minPassengers: e.target.value }))} />
              </Field>
              <Field htmlFor="wt-max-pax" label="Khách tối đa *">
                <input id="wt-max-pax" type="number" min={1} required value={form.maxPassengers} onChange={e => setForm(f => ({ ...f, maxPassengers: e.target.value }))} />
              </Field>
              <Field htmlFor="wt-max-cabins" label="Số cabin tối đa">
                <input
                  id="wt-max-cabins"
                  type="number"
                  min={1}
                  step={1}
                  placeholder="Không giới hạn"
                  value={form.maxCabins}
                  onChange={e => setForm(f => ({ ...f, maxCabins: e.target.value }))}
                />
              </Field>
              <Field htmlFor="wt-min-days" label="Số ngày tối thiểu *">
                <input id="wt-min-days" type="number" min={1} required value={form.minTripDays} onChange={e => setForm(f => ({ ...f, minTripDays: e.target.value }))} />
              </Field>
              <Field htmlFor="wt-max-days" label="Số ngày tối đa *">
                <input id="wt-max-days" type="number" min={1} required value={form.maxTripDays} onChange={e => setForm(f => ({ ...f, maxTripDays: e.target.value }))} />
              </Field>
            </div>

            <RoleCountsEditor
              label="Định biên chức danh trong đội *"
              entries={roleEntries}
              onChange={setRoleEntries}
              positions={positions}
            />

            <Field htmlFor="wt-evidence" label="Căn cứ xác minh *">
              <textarea id="wt-evidence" rows={3} required value={form.evidence} onChange={e => setForm(f => ({ ...f, evidence: e.target.value }))} />
            </Field>
          </form>
        </Modal>
      )}

      {rosterTarget && (
        <Modal
          wide
          title={`Thành viên đội ${rosterTarget.teamCode}`}
          busy={busyId === 'roster' || busyId === 'roster-reconcile'}
          onClose={() => {
            if (rosterPhase === 'SUBMITTING' || rosterPhase === 'RECONCILING') return
            if (rosterLocked) setRosterTarget(null)
            else resetRosterModalState()
          }}
          footer={
            <>
              <Button
                tone="secondary"
                disabled={rosterPhase === 'SUBMITTING' || rosterPhase === 'RECONCILING'}
                onClick={() => {
                  if (rosterLocked) setRosterTarget(null)
                  else resetRosterModalState()
                }}
              >
                {rosterLocked ? 'Ẩn hộp thoại (giữ chờ đối chiếu)' : 'Hủy'}
              </Button>
              {rosterPhase === 'UNCERTAIN' || rosterPhase === 'CONFLICT' ? (
                <>
                  <Button tone="secondary" busy={busyId === 'roster-reconcile'} onClick={() => void reconcileRoster()}>
                    Đối chiếu trạng thái
                  </Button>
                  {rosterPhase === 'CONFLICT' && conflictCanonicalTeam && (
                    <Button onClick={adoptCanonicalRoster}>
                      Dùng danh sách hiện hành
                    </Button>
                  )}
                </>
              ) : (
                <Button busy={busyId === 'roster'} disabled={rosterLocked || !actorId} onClick={() => void saveRoster()}>
                  Lưu danh sách thành viên
                </Button>
              )}
            </>
          }
        >
          <div className={styles.stack}>
            {rosterError && (
              <Notice
                title={rosterPhase === 'CONFLICT' ? 'Phát hiện thay đổi danh sách thành viên' : 'Chưa xác nhận được danh sách thành viên'}
                tone={rosterPhase === 'CONFLICT' ? 'warning' : 'error'}
              >
                <p>{rosterError}</p>
                {rosterPhase === 'CONFLICT' && conflictCanonicalTeam && (
                  <div className={styles.stack}>
                    <p>
                      <strong>Danh sách hiện hành trên máy chủ ({conflictCanonicalTeam.members.length}):</strong>{' '}
                      {conflictCanonicalTeam.members.length > 0
                        ? conflictCanonicalTeam.members.map(m => m.fullName).join(', ')
                        : 'Chưa có thành viên'}
                    </p>
                    <p>
                      <strong>Danh sách bạn đang chọn ({selectedMembers.length}):</strong>{' '}
                      {selectedMembers.length > 0
                        ? selectedMembers
                            .map(id => workforceMembers.find(m => m.memberId === id)?.fullName ?? 'Thành viên đã chọn')
                            .join(', ')
                        : 'Chưa chọn thành viên'}
                    </p>
                  </div>
                )}
              </Notice>
            )}
            <p className={styles.muted}>Chọn nhân sự thuộc nhà cung cấp này để gán vào đội (đã chọn {selectedMembers.length}/{rosterTarget.plannedHeadcount}).</p>
            {workforceMembers.length === 0 ? (
              <Empty title="Nhà cung cấp chưa có nhân sự nào trong danh mục" />
            ) : (
              <DataTable label="Nhân sự nhà cung cấp" headers={['Chọn', 'Họ tên', 'Chức danh', 'Hạn chứng chỉ', 'Trạng thái']}>
                {workforceMembers.map(member => {
                  const checked = selectedMembers.includes(member.memberId)
                  const allowedPositions=rosterTarget.teamType==='HOUSEKEEPING'?references.data?.housekeepingPositions??[]:references.data?.crewPositions??[]
                  const compatible=allowedPositions.includes(member.positionCode)
                  return (
                    <tr key={member.memberId}>
                      <td>
                        <input
                          type="checkbox"
                          aria-label={`Chọn ${member.fullName}`}
                          checked={checked}
                          disabled={rosterLocked || (!compatible&&!checked)}
                          onChange={() =>
                            setSelectedMembers(prev =>
                              checked ? prev.filter(id => id !== member.memberId) : [...prev, member.memberId],
                            )
                          }
                        />
                      </td>
                      <th scope="row">{member.fullName} ({member.memberCode})</th>
                      <td>{WORKFORCE_POSITION_LABELS[member.positionCode]??positionCodeLabel(member.positionCode)}{!compatible&&<span className={styles.subtext}> — Không phù hợp loại đội</span>}</td>
                      <td>{member.credentialValidUntil ?? 'Chưa có'}</td>
                      <td>{MEMBER_STATUS_LABELS[member.status]??'Chưa xác định'}</td>
                    </tr>
                  )
                })}
              </DataTable>
            )}
          </div>
        </Modal>
      )}
    </Panel>
  )
}
