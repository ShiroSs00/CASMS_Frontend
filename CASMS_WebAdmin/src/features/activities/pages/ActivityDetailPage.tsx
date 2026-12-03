import { useSessionAccess } from '@/shared/auth'
import { routes, workspaceFromPathname } from '@/shared/routing'
import { Fragment, useCallback, useMemo, useState } from 'react'
import { useLocation, useParams, useSearchParams } from 'react-router'
import { useReadQuery } from '@/shared/api'
import { cruiseContextReturn } from '@/shared/lib/cruise-context'
import { Badge, ButtonLink, Notice, PageHeader, Panel, RecordFacts, Tabs } from '@/shared/ui'
import { activityApi } from '../api/activity-api'
import { ActivityFrame, ActivityState } from '../components/ActivityUI'
import { activityTime, activityStatusLabels, type Activity, type Availability } from '../model/activity'
import { ActivityOperations } from '../components/ActivityOperations'
import { RegistrationPanel } from '../components/RegistrationPanel'
import styles from '../components/Activities.module.css'

function registrationStateLabel(availability: Availability): string {
  if (availability.acceptingRegistrations) return 'Đang nhận đăng ký'
  switch (availability.registrationBlocker) {
    case 'CRUISE_IN_PREPARATION':
      return 'Chưa nhận đăng ký (chuyến đang chuẩn bị)'
    case 'ACTIVITY_NOT_OPEN':
      return 'Chưa mở đăng ký'
    case 'ACTIVITY_EXPIRED':
      return 'Đã qua thời gian đăng ký'
    case 'CAPACITY_FULL':
      return 'Đã đủ sức chứa'
    case 'ACTIVITY_CANCELLED':
      return 'Hoạt động đã hủy'
    case 'ACTIVITY_COMPLETED':
      return 'Hoạt động đã hoàn thành'
    default:
      return availability.status === 'OPEN' ? 'Đang nhận đăng ký' : 'Chưa nhận đăng ký'
  }
}

function ActivityScheduleSummary({
  activity,
  available,
}: {
  activity: Activity
  available: ReturnType<typeof useReadQuery<Availability | null>>
}) {
  const id = activity.id
  const schedule = useReadQuery('activity-schedule:' + id, useCallback(signal => activityApi.schedule(id, signal), [id]))
  const availData = available.data
  return (
    <section className={styles.scheduleFacts} aria-label="Sức chứa và lịch hoạt động">
      <h2>Khả năng tiếp nhận</h2>
      <ActivityState {...available} />
      {availData && <RecordFacts entries={[
        ['Trạng thái tiếp nhận', registrationStateLabel(availData)],
        ['Sức chứa cấu hình', `${availData.capacity} chỗ`],
        ...(availData.acceptingRegistrations
          ? [['Chỗ còn có thể đăng ký', `${availData.availableSeats} chỗ`] as const]
          : availData.physicalRemaining != null
            ? [['Sức chứa vật lý còn lại', `${availData.physicalRemaining} chỗ`] as const]
            : []),
      ]} />}
      <ActivityState {...schedule} />
      {schedule.data && <p>{schedule.data.conflictFree ? 'Khu vực cho phép dùng chung theo lịch hoạt động. Nhân sự và các điều kiện tài nguyên khác được kiểm tra riêng.' : `Cần kiểm tra ${schedule.data.conflicts} xung đột lịch.`}</p>}
    </section>
  )
}

function staffInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean)
  if (!parts.length) return '?'
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase()
  return `${parts[0][0] ?? ''}${parts[parts.length - 1][0] ?? ''}`.toUpperCase()
}

type DetailTab = 'overview' | 'registrations' | 'participation'
const activityCategoryLabels: Record<string, string> = {
  ENTERTAINMENT: 'Giải trí & nghệ thuật',
  SPORTS_WELLNESS: 'Thể thao & sức khỏe',
  FAMILY_KIDS: 'Gia đình & trẻ em',
  SPECIAL_EVENTS: 'Sự kiện đặc biệt',
}

export function ActivityDetailPage({ recordId, embedded = false, onDeleted }: { recordId?: string; embedded?: boolean; onDeleted?: () => void } = {}) {
  const access = useSessionAccess()
  const params = useParams(), [searchParams] = useSearchParams(), activityId = recordId ?? params.activityId ?? ''
  const Frame = embedded ? Fragment : ActivityFrame
  const query = useReadQuery('activity:' + access.userId + ':' + activityId, useCallback(signal => activityApi.read(activityId, signal), [activityId]))
  const activity = query.data
  const occurrence = activity && activity.catalogEntry !== true ? activity : null
  const availability = useReadQuery(
    'activity-availability:' + (occurrence?.id ?? ''),
    useCallback(signal => occurrence ? activityApi.availability(occurrence.id, signal) : Promise.resolve(null), [occurrence]),
  )
  const [detailTab, setDetailTab] = useState<DetailTab>('overview')
  const rawReturnTo = searchParams.get('returnTo')
  const occurrenceCruiseId = occurrence?.cruiseId ?? null
  const responsibleUserId = occurrence?.responsibleUserId ?? null
  const contextCruiseId = searchParams.get('cruiseId') ?? occurrenceCruiseId
  const safeReturnTo = rawReturnTo ? cruiseContextReturn(rawReturnTo, contextCruiseId) : null
  const canReadCruiseStaff = Boolean(occurrenceCruiseId && responsibleUserId && access.canDo('CRUISE_STAFF_READ'))
  const staffQuery = useReadQuery<{ userId: string; username: string; fullName: string | null; status: string }[] | null>(
    `activity-cruise-staff:${access.userId ?? 'anon'}:${occurrenceCruiseId ?? ''}:${canReadCruiseStaff}`,
    useCallback(
      (signal) => (canReadCruiseStaff && occurrenceCruiseId ? activityApi.cruiseStaff(occurrenceCruiseId, signal) : Promise.resolve(null)),
      [canReadCruiseStaff, occurrenceCruiseId],
    ),
  )
  const assignedStaff = useMemo(() => {
    if (!responsibleUserId || !staffQuery.data) return null
    return (
      staffQuery.data.find((item) => item.userId === responsibleUserId && item.status === 'ACTIVE')
      ?? staffQuery.data.find((item) => item.userId === responsibleUserId)
      ?? null
    )
  }, [responsibleUserId, staffQuery.data])
  const refreshAll = () => { query.retry(); availability.retry(); staffQuery.retry() }
  const location = useLocation()
  const isOnboardWorkspace = workspaceFromPathname(location.pathname) === 'onboard-staff'
  const returnLabel =
    safeReturnTo?.startsWith('/asm/programs') || safeReturnTo?.startsWith('/admin/program-operations')
      ? 'Quay lại quản lý chương trình'
      : 'Quay lại chương trình chuyến'

  if (isOnboardWorkspace || (!location.pathname.startsWith('/asm/') && access.roles.includes('ONBOARD_STAFF'))) return <Frame>
    <PageHeader title={activity?.name ?? 'Hoạt động được phân công'} actions={<ButtonLink tone="secondary" to={safeReturnTo ?? routes.onboardStaff.activities.list()}>{safeReturnTo ? 'Quay lại chương trình chuyến' : 'Về lịch hoạt động'}</ButtonLink>} />
    <ActivityState {...query} />
    {occurrence && <>
      <Panel title="Nhiệm vụ và địa điểm"><RecordFacts entries={[
        ['Bắt đầu · giờ Việt Nam', activityTime(occurrence.startTime)],
        ['Kết thúc · giờ Việt Nam', activityTime(occurrence.endTime)],
        ['Địa điểm', occurrence.location || 'Chưa ghi địa điểm'],
        ['Boong / cabin', [occurrence.deckName || (occurrence.deckNumber != null ? `Boong ${occurrence.deckNumber}` : ''), occurrence.cabinNumber ? `Cabin ${occurrence.cabinNumber}` : ''].filter(Boolean).join(' · ') || 'Chưa ghi nhận'],
        ['Trạng thái hoạt động', activityStatusLabels[occurrence.status] ?? 'Cần kiểm tra trạng thái'],
        ['Hướng dẫn thực hiện', occurrence.description || 'Chưa có hướng dẫn bổ sung'],
      ]} /></Panel>
      {occurrence.cruiseId && availability.data && availability.data.canManageLifecycle !== false && availability.data.cruiseStatus !== 'DRAFT' && (
        <RegistrationPanel context={{ kind: 'activities', id: occurrence.id, cruiseId: occurrence.cruiseId, status: occurrence.status, startTime: occurrence.startTime, endTime: occurrence.endTime, canManageLifecycle: availability.data.canManageLifecycle, cruiseStatus: availability.data.cruiseStatus }} />
      )}
      <ActivityOperations activity={occurrence} availability={availability.data} availabilityLoading={availability.loading} availabilityError={availability.error} onChanged={refreshAll} />
    </>}
  </Frame>
  if (activity?.catalogEntry === true) return <Frame>
    <ActivityOperations key={activity.id} activity={activity} onChanged={query.retry} onDeleted={onDeleted} renderCatalogHeader={deleteAction => {
      const editAction = access.canDo('ACTIVITY_UPDATE') && <ButtonLink tone={embedded ? 'secondary' : 'primary'} to={routes.asm.catalog.activities.edit(activity.id)}>Chỉnh sửa</ButtonLink>
      return embedded
        ? (editAction || deleteAction) && <div className={styles.actions}>{editAction}{deleteAction}</div>
        : <PageHeader title={activity.name} actions={<>
          <ButtonLink tone="secondary" to={routes.asm.catalog.activities.list()}>Danh mục hoạt động</ButtonLink>
          {editAction}
          {deleteAction}
        </>} />
    }} />
    <Panel><RecordFacts entries={[
      ['Mã hoạt động', activity.code],
      ['Nhóm hoạt động', activity.category ? (activityCategoryLabels[activity.category] ?? 'Chưa phân nhóm') : 'Chưa phân nhóm'],
      ['Sức chứa mặc định', activity.capacity ?? 'Chưa cấu hình'],
      ['Nhân sự mặc định', `${activity.requiredStaffCount ?? 1} nhân viên`],
      ['Giá tham chiếu', activity.price == null ? 'Chưa cấu hình' : `${activity.price.toLocaleString('vi-VN')} ${activity.currencyCode ?? 'VND'}`],
      ...(activity.description ? [['Mô tả', activity.description] as const] : []),
    ]} /></Panel>
  </Frame>
  return <Frame>{!embedded && <PageHeader title={activity?.name ?? 'Chi tiết hoạt động'} actions={<>{safeReturnTo
    ? <ButtonLink tone="secondary" to={safeReturnTo}>{returnLabel}</ButtonLink>
    : occurrence?.cruiseId
      ? <ButtonLink tone="secondary" to={routes.asm.programs.detail(occurrence.cruiseId)}>Quản lý chương trình</ButtonLink>
      : <ButtonLink tone="secondary" to={routes.asm.catalog.activities.list()}>Danh sách hoạt động</ButtonLink>}</>} />}<ActivityState {...query} />
    {occurrence && <>
      <Tabs
        id="activity-detail-tabs"
        label="Chi tiết hoạt động"
        value={detailTab}
        onChange={setDetailTab}
        items={[
          { key: 'overview', label: 'Tổng quan' },
          { key: 'registrations', label: 'Đăng ký' },
          { key: 'participation', label: 'Tiến độ tham gia' },
        ]}
      />
      {detailTab === 'overview' && (
        <>
          <div className={styles.detailLayout}>
            <Panel title="Thông tin hoạt động">
              <RecordFacts entries={[
                ['Mã hoạt động', occurrence.code],
                ['Trạng thái', <Badge label={activityStatusLabels[occurrence.status] ?? 'Trạng thái chưa được hỗ trợ'} tone={occurrence.status === 'CANCELLED' ? 'error' : occurrence.status === 'IN_PROGRESS' ? 'info' : occurrence.status === 'COMPLETED' ? 'success' : 'neutral'} />],
                ['Thời gian', `${activityTime(occurrence.startTime)} → ${activityTime(occurrence.endTime)}`],
                ['Địa điểm', [occurrence.deckName || (occurrence.deckNumber != null ? `Boong ${occurrence.deckNumber}` : null), occurrence.cabinNumber ? `Cabin ${occurrence.cabinNumber}` : null].filter(Boolean).join(' · ') || 'Chưa có địa điểm được liên kết'],
                ['Mô tả địa điểm', occurrence.location || 'Chưa có mô tả'],
                ['Sức chứa', occurrence.capacity],
                ['Giá tham gia', occurrence.price === null ? 'Chưa cấu hình' : `${occurrence.price.toLocaleString('vi-VN')} ${occurrence.currencyCode ?? 'VND'}`],
                ...(assignedStaff ? [[
                  'Nhân sự phụ trách',
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: '8px' }}>
                    <span style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      width: '26px',
                      height: '26px',
                      borderRadius: '999px',
                      background: 'var(--bg-muted, #eaf1f4)',
                      color: 'var(--brand-navy, #0b2a4a)',
                      fontSize: '11px',
                      fontWeight: 700,
                    }}>
                      {staffInitials(assignedStaff.fullName ?? assignedStaff.username)}
                    </span>
                    <span>{assignedStaff.fullName ?? assignedStaff.username}</span>
                  </span>,
                ] as const] : []),
                ['Mô tả', occurrence.description || 'Chưa có mô tả'],
              ]} />
              {safeReturnTo
                ? <ButtonLink tone="secondary" to={safeReturnTo}>{returnLabel}</ButtonLink>
                : occurrence.cruiseId
                  ? <ButtonLink tone="secondary" to={routes.asm.preparation.detail(occurrence.cruiseId)}>Xem chuẩn bị chuyến</ButtonLink>
                  : <p>Hoạt động nguồn dùng để lập chương trình chuyến đi.</p>}
            </Panel>
            <aside className={styles.actionRail}>
              <ActivityOperations activity={occurrence} availability={availability.data} availabilityLoading={availability.loading} availabilityError={availability.error} onChanged={refreshAll} onDeleted={onDeleted} />
            </aside>
          </div>
          <ActivityScheduleSummary activity={occurrence} available={availability} />
        </>
      )}
      {detailTab === 'registrations' && (
        occurrence.cruiseId
          ? <RegistrationPanel
            key={`${occurrence.id}:${occurrence.status}:reg`}
            mode="registrations"
            context={{
              kind: 'activities',
              id: occurrence.id,
              cruiseId: occurrence.cruiseId,
              status: occurrence.status,
              startTime: occurrence.startTime,
              endTime: occurrence.endTime,
              canManageLifecycle: availability.data?.canManageLifecycle,
              cruiseStatus: availability.data?.cruiseStatus,
            }}
          />
          : <Notice title="Hoạt động chưa gắn chuyến khởi hành">Hoạt động chưa gắn với chuyến đi nên chưa có dữ liệu đăng ký.</Notice>
      )}
      {detailTab === 'participation' && (
        occurrence.cruiseId
          ? <RegistrationPanel
            key={`${occurrence.id}:${occurrence.status}:part`}
            mode="participation"
            context={{
              kind: 'activities',
              id: occurrence.id,
              cruiseId: occurrence.cruiseId,
              status: occurrence.status,
              startTime: occurrence.startTime,
              endTime: occurrence.endTime,
              canManageLifecycle: availability.data?.canManageLifecycle,
              cruiseStatus: availability.data?.cruiseStatus,
            }}
          />
          : <Notice title="Hoạt động chưa gắn chuyến khởi hành">Hoạt động chưa gắn với chuyến đi nên chưa có dữ liệu tiến độ tham gia.</Notice>
      )}
    </>}
  </Frame>
}
