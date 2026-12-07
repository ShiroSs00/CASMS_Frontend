import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import { Badge, Button, DataTable, Empty, Field, Loading, Modal, Notice, Panel } from '@/shared/ui'
import { formatMoney, formatSupplierV3Error, type SupplierWorkforceMemberDto } from '../model/supplier-v3'
import {
  workforceTeamApi,
  type TeamPricingUnit,
  type WorkforceTeam,
  type WorkforceTeamInput,
} from '../api/workforce-team-api'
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

function parseRoleCounts(raw: string): Record<string, number> | null {
  const result: Record<string, number> = {}
  const entries = raw
    .split(',')
    .map(part => part.trim())
    .filter(Boolean)
  if (entries.length === 0) return null
  for (const entry of entries) {
    const [role, countStr] = entry.split(':').map(s => s.trim())
    const count = Number(countStr)
    if (!role || !Number.isSafeInteger(count) || count <= 0) return null
    result[role.toUpperCase()] = count
  }
  return result
}

function formatRoleCountsInput(map: Record<string, number>): string {
  return Object.entries(map)
    .map(([k, v]) => `${k}:${v}`)
    .join(', ')
}

export function SupplierWorkforceTeamsPanel({
  supplierId,
  workforceMembers,
  canUpdate,
}: {
  supplierId: string
  workforceMembers: SupplierWorkforceMemberDto[]
  canUpdate: boolean
}) {
  const [teams, setTeams] = useState<WorkforceTeam[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [busyId, setBusyId] = useState('')
  const [actionError, setActionError] = useState<string | null>(null)
  const [actionSuccess, setActionSuccess] = useState<string | null>(null)
  const [tick, setTick] = useState(0)

  const [editorTarget, setEditorTarget] = useState<WorkforceTeam | 'new' | null>(null)
  const [rosterTarget, setRosterTarget] = useState<WorkforceTeam | null>(null)
  const [selectedMembers, setSelectedMembers] = useState<string[]>([])
  const lock = useRef(false)

  const [form, setForm] = useState({
    teamCode: '',
    teamName: '',
    teamType: 'SHIP_CREW',
    offeringId: '',
    trafficScope: 'DOMESTIC',
    minPassengers: '1',
    maxPassengers: '100',
    maxCabins: '',
    minTripDays: '1',
    maxTripDays: '7',
    plannedHeadcount: '1',
    roleCounts: 'CAPTAIN:1',
    pricingUnit: 'TEAM_TRIP' as TeamPricingUnit,
    referenceUnitCostVnd: '',
    costComponent: 'ALL_IN',
    evidence: '',
  })

  const reload = useCallback(() => {
    setLoading(true)
    setError(null)
    setTick(t => t + 1)
  }, [])

  useEffect(() => {
    const controller = new AbortController()
    void workforceTeamApi
      .list(supplierId, controller.signal)
      .then(rows => {
        if (controller.signal.aborted) return
        setTeams(rows)
        setError(null)
        setLoading(false)
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted) return
        setError(formatSupplierV3Error(err, 'Không thể tải danh sách đội nhân lực.'))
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
      teamType: 'SHIP_CREW',
      offeringId: '',
      trafficScope: 'DOMESTIC',
      minPassengers: '1',
      maxPassengers: '100',
      maxCabins: '',
      minTripDays: '1',
      maxTripDays: '7',
      plannedHeadcount: '1',
      roleCounts: 'CAPTAIN:1',
      pricingUnit: 'TEAM_TRIP',
      referenceUnitCostVnd: '',
      costComponent: 'ALL_IN',
      evidence: '',
    })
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
      trafficScope: team.trafficScope,
      minPassengers: String(team.minPassengers),
      maxPassengers: String(team.maxPassengers),
      maxCabins: team.maxCabins == null ? '' : String(team.maxCabins),
      minTripDays: String(team.minTripDays),
      maxTripDays: String(team.maxTripDays),
      plannedHeadcount: String(team.plannedHeadcount),
      roleCounts: formatRoleCountsInput(team.roleCounts),
      pricingUnit: (team.pricingUnit in pricingUnitLabels ? team.pricingUnit : 'TEAM_TRIP') as TeamPricingUnit,
      referenceUnitCostVnd: String(team.referenceUnitCostVnd),
      costComponent: team.costComponent ?? 'ALL_IN',
      evidence: team.evidence ?? '',
    })
    setEditorTarget(team)
  }

  async function saveTeam(event: FormEvent) {
    event.preventDefault()
    if (!canUpdate || lock.current) return
    const parsedRoles = parseRoleCounts(form.roleCounts)
    if (!parsedRoles) {
      setActionError('Định biên chức danh cần theo dạng CHUC_DANH:SO_LUONG (ví dụ CAPTAIN:1, DECK_HAND:4).')
      return
    }
    if (form.teamType === 'SHIP_CREW' && parsedRoles.CAPTAIN !== 1) {
      setActionError('Đội vận hành tàu bắt buộc có đúng 1 thuyền trưởng (CAPTAIN:1).')
      return
    }
    if (!form.teamName.trim() || !form.evidence.trim() || !form.referenceUnitCostVnd.trim()) {
      setActionError('Vui lòng nhập đầy đủ tên đội, đơn giá tham chiếu và căn cứ xác minh.')
      return
    }

    const body: WorkforceTeamInput = {
      teamCode: form.teamCode.trim() || null,
      teamName: form.teamName.trim(),
      teamType: form.teamType,
      offeringId: form.offeringId.trim() || null,
      trafficScope: form.trafficScope,
      minPassengers: Number(form.minPassengers),
      maxPassengers: Number(form.maxPassengers),
      maxCabins: form.maxCabins.trim() ? Number(form.maxCabins) : null,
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
    } catch (err) {
      setActionError(formatSupplierV3Error(err, 'Không thể lưu đội nhân lực.'))
    } finally {
      lock.current = false
      setBusyId('')
    }
  }

  async function saveRoster() {
    if (!rosterTarget || !canUpdate || lock.current) return
    lock.current = true
    setBusyId('roster')
    setActionError(null)
    try {
      await workforceTeamApi.replaceMembers(supplierId, rosterTarget.teamId, selectedMembers, rosterTarget.revision)
      setActionSuccess('Đã cập nhật danh sách thành viên đội.')
      setRosterTarget(null)
      reload()
    } catch (err) {
      setActionError(formatSupplierV3Error(err, 'Không thể cập nhật thành viên đội.'))
    } finally {
      lock.current = false
      setBusyId('')
    }
  }

  async function handleLifecycle(team: WorkforceTeam, action: 'activate' | 'retire') {
    if (!canUpdate || lock.current) return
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
            headers={['Đội', 'Loại & Phạm vi', 'Quân số / Danh sách', 'Đơn giá', 'Trạng thái', 'Thao tác']}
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
                      {team.trafficScope} · {team.minPassengers}–{team.maxPassengers} khách · {team.minTripDays}–{team.maxTripDays} ngày
                    </div>
                  </td>
                  <td>
                    <div>{team.actualRosterCount}/{team.plannedHeadcount} người</div>
                    <div className={styles.muted}>{formatRoleCountsInput(team.roleCounts)}</div>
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
                          <Button tone="text" size="compact" autoWidth onClick={() => openEdit(team)}>Sửa</Button>
                          <Button
                            tone="text"
                            size="compact"
                            autoWidth
                            onClick={() => {
                              setSelectedMembers(team.members.map(m => m.memberId))
                              setRosterTarget(team)
                            }}
                          >
                            Thành viên
                          </Button>
                          <Button
                            tone="secondary"
                            size="compact"
                            autoWidth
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
          <form id="workforce-team-form" className={styles.formGrid} onSubmit={e => void saveTeam(e)}>
            <Field htmlFor="wt-code" label="Mã đội">
              <input id="wt-code" value={form.teamCode} onChange={e => setForm(f => ({ ...f, teamCode: e.target.value }))} />
            </Field>
            <Field htmlFor="wt-name" label="Tên đội *">
              <input id="wt-name" required value={form.teamName} onChange={e => setForm(f => ({ ...f, teamName: e.target.value }))} />
            </Field>
            <Field htmlFor="wt-type" label="Loại đội *">
              <select id="wt-type" value={form.teamType} onChange={e => setForm(f => ({ ...f, teamType: e.target.value }))}>
                <option value="SHIP_CREW">Đội vận hành tàu</option>
                <option value="HOUSEKEEPING">Đội buồng phòng</option>
              </select>
            </Field>
            <Field htmlFor="wt-scope" label="Phạm vi tuyến *">
              <select id="wt-scope" value={form.trafficScope} onChange={e => setForm(f => ({ ...f, trafficScope: e.target.value }))}>
                <option value="DOMESTIC">Nội địa</option>
                <option value="INTERNATIONAL">Quốc tế</option>
                <option value="ALL">Tất cả</option>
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
            <Field htmlFor="wt-roles" label="Định biên chức danh *" hint="Ví dụ: CAPTAIN:1, DECK_HAND:4">
              <input id="wt-roles" required value={form.roleCounts} onChange={e => setForm(f => ({ ...f, roleCounts: e.target.value }))} />
            </Field>
            <Field htmlFor="wt-min-pax" label="Khách tối thiểu *">
              <input id="wt-min-pax" type="number" min={0} required value={form.minPassengers} onChange={e => setForm(f => ({ ...f, minPassengers: e.target.value }))} />
            </Field>
            <Field htmlFor="wt-max-pax" label="Khách tối đa *">
              <input id="wt-max-pax" type="number" min={1} required value={form.maxPassengers} onChange={e => setForm(f => ({ ...f, maxPassengers: e.target.value }))} />
            </Field>
            <Field htmlFor="wt-min-days" label="Số ngày tối thiểu *">
              <input id="wt-min-days" type="number" min={1} required value={form.minTripDays} onChange={e => setForm(f => ({ ...f, minTripDays: e.target.value }))} />
            </Field>
            <Field htmlFor="wt-max-days" label="Số ngày tối đa *">
              <input id="wt-max-days" type="number" min={1} required value={form.maxTripDays} onChange={e => setForm(f => ({ ...f, maxTripDays: e.target.value }))} />
            </Field>
            <Field htmlFor="wt-offering" label="Mã phạm vi hợp đồng (offeringId)">
              <input id="wt-offering" value={form.offeringId} onChange={e => setForm(f => ({ ...f, offeringId: e.target.value }))} />
            </Field>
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
          busy={busyId === 'roster'}
          onClose={() => setRosterTarget(null)}
          footer={
            <>
              <Button tone="secondary" onClick={() => setRosterTarget(null)}>Hủy</Button>
              <Button busy={busyId === 'roster'} onClick={() => void saveRoster()}>Lưu danh sách thành viên</Button>
            </>
          }
        >
          <div className={styles.stack}>
            <p className={styles.muted}>Chọn nhân sự thuộc nhà cung cấp này để gán vào đội (đã chọn {selectedMembers.length}/{rosterTarget.plannedHeadcount}).</p>
            {workforceMembers.length === 0 ? (
              <Empty title="Nhà cung cấp chưa có nhân sự nào trong danh mục" />
            ) : (
              <DataTable label="Nhân sự nhà cung cấp" headers={['Chọn', 'Họ tên', 'Chức danh', 'Hạn chứng chỉ', 'Trạng thái']}>
                {workforceMembers.map(member => {
                  const checked = selectedMembers.includes(member.memberId)
                  return (
                    <tr key={member.memberId}>
                      <td>
                        <input
                          type="checkbox"
                          aria-label={`Chọn ${member.fullName}`}
                          checked={checked}
                          onChange={() =>
                            setSelectedMembers(prev =>
                              checked ? prev.filter(id => id !== member.memberId) : [...prev, member.memberId],
                            )
                          }
                        />
                      </td>
                      <th scope="row">{member.fullName} ({member.memberCode})</th>
                      <td>{member.positionCode}</td>
                      <td>{member.credentialValidUntil ?? 'Chưa có'}</td>
                      <td>{member.status}</td>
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
