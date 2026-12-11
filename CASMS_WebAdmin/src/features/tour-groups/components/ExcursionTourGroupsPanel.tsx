import { routes } from '@/shared/routing'
import { useCallback, useMemo } from 'react'
import { PermissionLink as Link, Badge, Button, ButtonLink, DataTable, Empty, Loading, Panel } from '@/shared/ui'
import { useReadQuery } from '@/shared/api'
import { useSessionAccess } from '@/shared/auth'
import { groupPassengerApi } from '../api/group-passenger-api'
import { tourGroupApi } from '../api/tour-group-api'
import { useTourResource } from '../hooks/useTourResource'
import { displayTime, coordinatorId, coordinatorName, type TourGroup } from '../model/tour-group'
import { GroupBadge, TourError } from './TourUI'
import styles from './TourGroups.module.css'

function guideInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean)
  if (!parts.length) return '?'
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase()
  return `${parts[0][0] ?? ''}${parts[parts.length - 1][0] ?? ''}`.toUpperCase()
}

function groupStageProgress(group: TourGroup): string {
  switch (group.status) {
    case 'PLANNED':
      if (group.assignedPassengers === 0) return 'Chờ phân bổ hành khách'
      return 'Chờ xác nhận điều kiện nhóm'
    case 'ASSEMBLING':
      return 'Đang tập trung · điểm danh khởi hành'
    case 'DEPARTED':
      return 'Đang di chuyển · chờ xác nhận trở về'
    case 'RETURNED':
      return 'Đã hoàn tất'
    case 'CANCELLED':
      return 'Đã hủy'
  }
}

export function ExcursionTourGroupsPanel({
  excursionId,
  cruiseId,
  returnTo,
}: {
  excursionId: string
  cruiseId?: string
  returnTo?: string
}) {
  const access = useSessionAccess()
  const load = useCallback((signal: AbortSignal) => tourGroupApi.list({ excursionId }, signal), [excursionId])
  const query = useTourResource(load)

  const groups = useMemo(() => query.data ?? [], [query.data])
  const preparableGroup = useMemo(
    () => groups.find(item => item.status === 'PLANNED' || item.status === 'ASSEMBLING') ?? null,
    [groups],
  )
  const canCheckUngrouped = Boolean(preparableGroup && access.canDo('TOUR_GROUP_PASSENGER_ASSIGN'))
  const ungroupedQuery = useReadQuery<{ passengerId: string; fullName: string }[] | null>(
    `excursion-ungrouped:${access.userId ?? 'anon'}:${excursionId}:${preparableGroup?.tourGroupId ?? ''}:${canCheckUngrouped}`,
    useCallback(
      async (signal) => {
        if (!canCheckUngrouped || !preparableGroup) return null
        try {
          return await groupPassengerApi.eligible(preparableGroup.tourGroupId, signal)
        } catch {
          return null
        }
      },
      [canCheckUngrouped, preparableGroup],
    ),
  )

  const navQuery = returnTo ? { returnTo } : undefined
  const newGroupUrl = cruiseId ? routes.asm.programs.groupNew(cruiseId, excursionId, navQuery) : ''

  return (
    <Panel title="Nhóm khách theo tour">
      <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: '12px', marginBottom: '12px' }}>
        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '8px' }}>
          <Badge label={query.loading || query.error ? 'Chưa xác minh số nhóm' : `Tổng nhóm: ${groups.length}`} tone="info" />
          {ungroupedQuery.data != null && (
            <Badge
              label={`Chưa phân nhóm (đủ điều kiện): ${ungroupedQuery.data.length}`}
              tone={ungroupedQuery.data.length > 0 ? 'warning' : 'success'}
            />
          )}
        </div>
        <div className={styles.actions}>
          {cruiseId && access.canDo('TOUR_GROUP_CREATE') && (
            <ButtonLink to={newGroupUrl}>+ Tạo nhóm khách</ButtonLink>
          )}
          <Button tone="secondary" disabled={query.loading} onClick={query.reload}>
            Tải lại
          </Button>
        </div>
      </div>

      {query.loading ? (
        <Loading label="Đang tải danh sách nhóm khách…" />
      ) : query.error != null ? (
        <TourError error={query.error} onRetry={query.reload} />
      ) : !groups.length ? (
        <Empty title="Chưa có nhóm khách">
          <p>Tạo nhóm khách mới để phân công điều phối viên và phân bổ hành khách cho tour này.</p>
        </Empty>
      ) : (
        <DataTable
          label="Nhóm khách trong tour"
          numericColumns={[3]}
          headers={['Mã nhóm', 'Nguồn cung hướng dẫn viên', 'Điều phối viên nội bộ', 'Đã phân bổ / Sức chứa', 'Giờ tập trung', 'Trạng thái', 'Tiến độ giai đoạn', 'Thao tác']}
        >
          {groups.map((group) => {
            const detailUrl = cruiseId ? routes.asm.programs.groupDetail(cruiseId, excursionId, group.tourGroupId, navQuery) : routes.asm.catalog.tourGroups.detail(group.tourGroupId)
            const guideDisplay = coordinatorName(group)?.trim() || (coordinatorId(group) ? 'Đã phân công' : '')
            return (
              <tr key={group.tourGroupId}>
                <td>
                  <Link className={styles.link} to={detailUrl}>
                    <strong>{group.groupCode}</strong>
                  </Link>
                </td>
                <td>
                  <Badge
                    label={
                      group.supplierCoverageConfirmed === true
                        ? 'Đã xác nhận cung ứng'
                        : group.supplierCoverageConfirmed === false
                          ? 'Chưa xác nhận cung ứng'
                          : 'Chưa đối chiếu'
                    }
                    tone={
                      group.supplierCoverageConfirmed === true
                        ? 'success'
                        : group.supplierCoverageConfirmed === false
                          ? 'warning'
                          : 'neutral'
                    }
                  />
                </td>
                <td>
                  {coordinatorId(group) ? (
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: '8px' }}>
                      <span
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          width: '24px',
                          height: '24px',
                          borderRadius: '999px',
                          background: 'var(--bg-muted, #eaf1f4)',
                          color: 'var(--brand-navy, #0b2a4a)',
                          fontSize: '11px',
                          fontWeight: 700,
                        }}
                      >
                        {guideInitials(guideDisplay)}
                      </span>
                      <span>{guideDisplay}</span>
                    </span>
                  ) : (
                    'Chưa phân công'
                  )}
                </td>
                <td data-numeric>{`${group.assignedPassengers} / ${group.maximumCapacity}`}</td>
                <td>{displayTime(group.assemblyTime)}</td>
                <td><GroupBadge status={group.status} /></td>
                <td>{groupStageProgress(group)}</td>
                <td>
                  <ButtonLink size="compact" autoWidth tone="secondary" to={detailUrl}>
                    Mở nhóm
                  </ButtonLink>
                </td>
              </tr>
            )
          })}
        </DataTable>
      )}
    </Panel>
  )
}
