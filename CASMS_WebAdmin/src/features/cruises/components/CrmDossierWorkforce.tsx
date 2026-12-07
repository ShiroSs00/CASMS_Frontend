import { useCallback } from 'react'
import { ApiError, useReadQuery } from '@/shared/api'
import { useSessionAccess } from '@/shared/auth'
import { Badge, Button, DataTable, Empty, Loading, Notice, RecordFacts } from '@/shared/ui'
import { crmDossierApi } from '../api/crm-dossier-api'
import { supplierWorkforceApi } from '../api/supplier-workforce-api'
import { formatWorkforceBlocker, formatWorkforceMoney, pricingUnitLabel, roleLabel, WORKFORCE_DUTY_LABELS } from '../model/supplier-workforce'
import styles from './CrmV3.module.css'

type SnapshotWorkforceTeam = {
  assignment_id?: string
  team_code?: string
  team_name?: string
  team_revision?: number
  headcount?: number
  billable_days?: number
  pricing_unit?: string
  quantity?: number
  unit_cost?: string | number
  currency?: string
  requirement_evidence?: string
}

type SnapshotWorkforceRequirement = {
  requirementCode?: string
  revision?: number
  trafficScope?: string | null
  maxServicePassengers?: number
  minCrew?: number
  minHousekeeping?: number
  evidence?: string | null
}

function readSnapshotTeams(snapshot: unknown): SnapshotWorkforceTeam[] {
  if (!snapshot || typeof snapshot !== 'object' || !('workforceTeamsV3' in snapshot)) return []
  const raw = (snapshot as { workforceTeamsV3?: unknown }).workforceTeamsV3
  return Array.isArray(raw) ? (raw as SnapshotWorkforceTeam[]) : []
}

function readSnapshotRequirement(snapshot: unknown): SnapshotWorkforceRequirement | null {
  if (!snapshot || typeof snapshot !== 'object' || !('workforceRequirementV3' in snapshot)) return null
  const raw = (snapshot as { workforceRequirementV3?: unknown }).workforceRequirementV3
  return raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as SnapshotWorkforceRequirement) : null
}

export function CrmDossierWorkforce({
  cruiseId,
  refreshKey,
  requestId,
  snapshot,
  historical = false,
}: {
  cruiseId: string
  refreshKey: string
  requestId?: string | null
  snapshot?: unknown
  historical?: boolean
}) {
  const access = useSessionAccess()
  const canReadWorkforce =
    !historical
    && (access.has('CRUISE_PREPARATION_SUBMIT')
      || access.roles.includes('OPERATIONS_MANAGER')
      || access.roles.includes('SHIP_MANAGER')
      || access.roles.includes('FINANCE_OFFICER'))
  const canReadStaff = !historical && access.has('CRUISE_STAFF_READ')

  const summaryKey = `crm-dossier-workforce:${cruiseId}`
  const summaryQuery = useReadQuery(
    `${summaryKey}:${refreshKey}:${canReadWorkforce}`,
    useCallback(signal => (canReadWorkforce ? supplierWorkforceApi.summary(cruiseId, signal) : Promise.resolve(null)), [cruiseId, canReadWorkforce]),
    summaryKey,
  )

  const staffKey = `crm-dossier-staff:${cruiseId}`
  const staffQuery = useReadQuery(
    `${staffKey}:${refreshKey}:${canReadStaff}`,
    useCallback(signal => (canReadStaff ? crmDossierApi.staff(cruiseId, signal) : Promise.resolve(null)), [cruiseId, canReadStaff]),
    staffKey,
  )

  const healthKey = `crm-dossier-health:${requestId ?? 'none'}`
  const healthQuery = useReadQuery(
    `${healthKey}:${refreshKey}:${Boolean(!historical && requestId)}`,
    useCallback(signal => (!historical && requestId ? crmDossierApi.resourceHealth(requestId, signal) : Promise.resolve(null)), [historical, requestId]),
    healthKey,
  )

  const snapshotTeams = readSnapshotTeams(snapshot)
  const snapshotRequirement = readSnapshotRequirement(snapshot)

  if (historical) {
    return (
      <div className={styles.section}>
        <p className={styles.muted}>Bản chụp định biên và đội nhân lực đã lưu trong hồ sơ nộp duyệt (chỉ xem).</p>
        {snapshotRequirement && (
          <RecordFacts entries={[
            ['Mã định biên trong hồ sơ', `${snapshotRequirement.requirementCode ?? '—'}${snapshotRequirement.revision != null ? ` · Phiên bản ${snapshotRequirement.revision}` : ''}`],
            ['Thuyền viên tối thiểu', snapshotRequirement.minCrew != null ? `${snapshotRequirement.minCrew} người` : '—'],
            ['Buồng phòng tối thiểu', snapshotRequirement.minHousekeeping != null ? `${snapshotRequirement.minHousekeeping} người` : '—'],
            ['Hành khách phục vụ tối đa', snapshotRequirement.maxServicePassengers != null ? `${snapshotRequirement.maxServicePassengers} khách` : '—'],
          ]} />
        )}
        {snapshotTeams.length > 0 ? (
          <DataTable
            label="Đội nhân lực trong bản chụp hồ sơ"
            headers={['Đội nhân lực', 'Phiên bản', 'Quân số', 'Đơn vị tính', 'Số lượng / Ngày', 'Đơn giá']}
            numericColumns={[1, 2, 4, 5]}
          >
            {snapshotTeams.map((team, idx) => (
              <tr key={team.assignment_id ?? `${team.team_code ?? 'team'}-${idx}`}>
                <th scope="row">
                  {team.team_name ?? 'Đội nhân lực'}
                  {team.team_code && <div className={styles.code}>{team.team_code}</div>}
                </th>
                <td className={styles.number}>{team.team_revision ?? '—'}</td>
                <td className={styles.number}>{team.headcount ?? '—'}</td>
                <td>{pricingUnitLabel(team.pricing_unit ?? null)}</td>
                <td className={styles.number}>
                  SL {team.quantity ?? '—'}{team.billable_days != null ? ` · ${team.billable_days} ngày` : ''}
                </td>
                <td className={styles.number}>{formatWorkforceMoney(team.unit_cost ?? null, team.currency ?? 'VND')}</td>
              </tr>
            ))}
          </DataTable>
        ) : !snapshotRequirement ? (
          <p className={styles.muted}>Hồ sơ lịch sử này được lập trước khi lưu bản chụp đội nhân lực chi tiết.</p>
        ) : null}
      </div>
    )
  }

  const summary = summaryQuery.data
  const activeAssignments = (summary?.assignments ?? []).filter(item => item.status !== 'CANCELLED')

  return (
    <div className={styles.section}>
      <div className={styles.econHead}>
        <div className={styles.econTitleGroup}>
          <h4>Đội nhân lực thuê ngoài &amp; định biên hiện tại</h4>
          {summary && (
            <Badge
              label={summary.blockers.length === 0 ? 'Đáp ứng định biên' : `Còn ${summary.blockers.length} điểm chặn`}
              tone={summary.blockers.length === 0 ? 'success' : 'warning'}
            />
          )}
        </div>
        <Button tone="text" size="compact" autoWidth busy={summaryQuery.refreshing} onClick={() => { summaryQuery.retry(); staffQuery.retry(); healthQuery.retry() }}>
          Tải lại nhân lực
        </Button>
      </div>

      {summaryQuery.loading && !summary && <Loading label="Đang tải tổng hợp nhân lực V55…" />}
      {summaryQuery.error && !summary && (
        <Notice title="Chưa tải được tổng hợp nhân lực V55" tone={summaryQuery.error instanceof ApiError && summaryQuery.error.status === 403 ? 'warning' : 'error'}>
          <p>{summaryQuery.error.message}</p>
        </Notice>
      )}

      {summary && (
        <>
          {summary.requirement && (
            <RecordFacts entries={[
              ['Mã định biên đã duyệt', `${summary.requirement.requirementCode} · Phiên bản ${summary.requirement.revision}`],
              ['Thuyền viên tối thiểu', `${summary.requirement.minCrew} người`],
              ['Buồng phòng tối thiểu', `${summary.requirement.minHousekeeping} người`],
              ['Nhân sự nội bộ gắn chuyến', `${summary.companyStaff.length} người`],
            ]} />
          )}

          {summary.blockers.length > 0 && (
            <Notice title="Các điểm chặn nhân lực hiện tại" tone="warning">
              <ul className={styles.warningList}>
                {summary.blockers.map(code => <li key={code}>{formatWorkforceBlocker(code)}</li>)}
              </ul>
            </Notice>
          )}

          {activeAssignments.length > 0 ? (
            <DataTable
              label="Phân công đội nhân lực thuê ngoài"
              headers={['Đội / Nhiệm vụ', 'Quân số', 'Đơn vị tính', 'Số lượng / Ngày', 'Thành tiền']}
              numericColumns={[1, 3, 4]}
            >
              {activeAssignments.map(row => (
                <tr key={row.assignmentId}>
                  <th scope="row">
                    {row.teamName ?? (row.duty ? WORKFORCE_DUTY_LABELS[row.duty] : 'Đội nhân lực')}
                    {row.teamCode && <div className={styles.code}>{row.teamCode}</div>}
                  </th>
                  <td className={styles.number}>{row.headcountSnapshot ?? row.memberIds.length}</td>
                  <td>{pricingUnitLabel(row.pricingUnit)}</td>
                  <td className={styles.number}>
                    SL {row.quantity ?? '—'}{row.billableDaysSnapshot != null ? ` · ${row.billableDaysSnapshot} ngày` : ''}
                  </td>
                  <td className={styles.number}>{formatWorkforceMoney(row.totalCostVnd, row.currency ?? 'VND')}</td>
                </tr>
              ))}
            </DataTable>
          ) : (
            <Empty title="Chưa có phân công đội nhân lực thuê ngoài" />
          )}
        </>
      )}

      {healthQuery.data && (
        <div className={styles.econBlock}>
          <h4>Tình trạng nguồn lực yêu cầu chuẩn bị</h4>
          <RecordFacts entries={[
            ['Trạng thái nguồn lực', healthQuery.data.healthy === true ? 'Đáp ứng' : healthQuery.data.healthy === false ? 'Cần rà soát' : (healthQuery.data.status ?? 'Đã kiểm tra')],
          ]} />
          {healthQuery.data.blockers && healthQuery.data.blockers.length > 0 && (
            <ul className={styles.warningList}>
              {healthQuery.data.blockers.map(code => <li key={code}>{formatWorkforceBlocker(code)}</li>)}
            </ul>
          )}
        </div>
      )}

      {canReadStaff && staffQuery.data && (
        <div className={styles.econBlock}>
          <h4>Danh sách nhân sự nội bộ trên chuyến ({staffQuery.data.length})</h4>
          {staffQuery.data.length > 0 ? (
            <DataTable label="Nhân sự nội bộ trên chuyến" headers={['Họ tên / Tài khoản', 'Vai trò trên chuyến', 'Trạng thái']}>
              {staffQuery.data.map(member => (
                <tr key={member.userId}>
                  <th scope="row">{member.fullName ?? member.username ?? member.userId}</th>
                  <td>{roleLabel(member.roleInCruise ?? member.role ?? '—')}</td>
                  <td>{member.status ?? 'Đã phân công'}</td>
                </tr>
              ))}
            </DataTable>
          ) : (
            <p className={styles.muted}>Chưa có nhân sự nội bộ được gán trực tiếp trên chuyến.</p>
          )}
        </div>
      )}

      {(snapshotTeams.length > 0 || snapshotRequirement) && (
        <div className={styles.econBlock}>
          <h4>Bản chụp nhân lực đã gửi</h4>
          <p className={styles.muted}>Dữ liệu đóng băng tại thời điểm nộp hồ sơ gần nhất (chỉ xem).</p>
          {snapshotRequirement && (
            <RecordFacts entries={[
              ['Mã định biên đã gửi', `${snapshotRequirement.requirementCode ?? '—'}${snapshotRequirement.revision != null ? ` · Phiên bản ${snapshotRequirement.revision}` : ''}`],
              ['Thuyền viên tối thiểu', snapshotRequirement.minCrew != null ? `${snapshotRequirement.minCrew} người` : '—'],
              ['Buồng phòng tối thiểu', snapshotRequirement.minHousekeeping != null ? `${snapshotRequirement.minHousekeeping} người` : '—'],
            ]} />
          )}
          {snapshotTeams.length > 0 && (
            <DataTable
              label="Bản chụp đội nhân lực"
              headers={['Đội nhân lực', 'Phiên bản', 'Quân số', 'Đơn vị tính', 'Đơn giá']}
              numericColumns={[1, 2, 4]}
            >
              {snapshotTeams.map((team, idx) => (
                <tr key={team.assignment_id ?? `${team.team_code ?? 'snap'}-${idx}`}>
                  <th scope="row">{team.team_name ?? team.team_code ?? 'Đội nhân lực'}</th>
                  <td className={styles.number}>{team.team_revision ?? '—'}</td>
                  <td className={styles.number}>{team.headcount ?? '—'}</td>
                  <td>{pricingUnitLabel(team.pricing_unit ?? null)}</td>
                  <td className={styles.number}>{formatWorkforceMoney(team.unit_cost ?? null, team.currency ?? 'VND')}</td>
                </tr>
              ))}
            </DataTable>
          )}
        </div>
      )}
    </div>
  )
}
