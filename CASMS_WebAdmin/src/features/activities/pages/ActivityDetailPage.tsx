import { useSessionAccess } from '@/shared/auth'
import { Fragment, useCallback } from 'react'
import { useParams } from 'react-router'
import { useReadQuery } from '@/shared/api'
import { Badge, ButtonLink, PageHeader, Panel, RecordFacts } from '@/shared/ui'
import { activityApi } from '../api/activity-api'
import { ActivityFrame, ActivityState } from '../components/ActivityUI'
import { activityTime, activityStatusLabels, type Activity } from '../model/activity'
import { ActivityOperations } from '../components/ActivityOperations'
import { RegistrationPanel } from '../components/RegistrationPanel'
import styles from '../components/Activities.module.css'

function ActivityRelated({ activity }: { activity: Activity }) {
  const access = useSessionAccess()
  const id = activity.id
  const available = useReadQuery('activity-availability:' + id, useCallback(signal => activityApi.availability(id, signal), [id]))
  const schedule = useReadQuery('activity-schedule:' + id, useCallback(signal => activityApi.schedule(id, signal), [id]))
  return <>
    <section className={styles.scheduleFacts} aria-label="Sức chứa và lịch hoạt động"><h2>Khả năng tiếp nhận</h2><ActivityState {...available} />{available.data && <RecordFacts entries={[
      ['Chỗ còn lại', available.data.availableSeats], ['Sức chứa', available.data.capacity],
    ]} />}<ActivityState {...schedule} />{schedule.data && <p>{schedule.data.conflictFree ? 'Chưa phát hiện xung đột lịch.' : `Cần kiểm tra ${schedule.data.conflicts} xung đột lịch.`}</p>}</section>
    {activity.cruiseId && access.can({mode:'ANY',permissions:['ACTIVITY_ATTENDANCE','ACTIVITY_REGISTRATION']}) && <RegistrationPanel key={activity.id + activity.status} context={{kind: 'activities', id, cruiseId: activity.cruiseId, status: activity.status, startTime: activity.startTime, endTime: activity.endTime}} />}
  </>
}
const activityCategoryLabels: Record<string, string> = {
  ENTERTAINMENT: 'Giải trí & nghệ thuật',
  SPORTS_WELLNESS: 'Thể thao & sức khỏe',
  FAMILY_KIDS: 'Gia đình & trẻ em',
  SPECIAL_EVENTS: 'Sự kiện đặc biệt',
}

export function ActivityDetailPage({ recordId, embedded = false, onDeleted }: { recordId?: string; embedded?: boolean; onDeleted?: () => void } = {}) {
  const access = useSessionAccess()
  const params = useParams(), activityId = recordId ?? params.activityId ?? ''
  const Frame = embedded ? Fragment : ActivityFrame
  const query = useReadQuery('activity:' + access.userId + ':' + activityId, useCallback(signal => activityApi.read(activityId, signal), [activityId]))
  const activity = query.data
  if (access.roles.includes('ONBOARD_STAFF')) return <Frame>
    <PageHeader title={activity?.name ?? 'Hoạt động được phân công'} actions={<ButtonLink tone="secondary" to="/admin/activities">Về lịch hoạt động</ButtonLink>} />
    <ActivityState {...query} />
    {activity && activity.catalogEntry !== true && <>
      <Panel title="Nhiệm vụ và địa điểm"><RecordFacts entries={[
        ['Bắt đầu · giờ Việt Nam', activityTime(activity.startTime)],
        ['Kết thúc · giờ Việt Nam', activityTime(activity.endTime)],
        ['Địa điểm', activity.location || 'Chưa ghi địa điểm'],
        ['Boong / cabin', [activity.deckName || (activity.deckNumber != null ? `Boong ${activity.deckNumber}` : ''), activity.cabinNumber ? `Cabin ${activity.cabinNumber}` : ''].filter(Boolean).join(' · ') || 'Chưa ghi nhận'],
        ['Trạng thái hoạt động', activityStatusLabels[activity.status] ?? 'Cần kiểm tra trạng thái'],
        ['Hướng dẫn thực hiện', activity.description || 'Chưa có hướng dẫn bổ sung'],
      ]} /></Panel>
      {activity.cruiseId && <RegistrationPanel context={{ kind: 'activities', id: activity.id, cruiseId: activity.cruiseId, status: activity.status, startTime: activity.startTime, endTime: activity.endTime }} />}
      <ActivityOperations activity={activity} onChanged={query.retry} />
    </>}
  </Frame>
  if (activity?.catalogEntry === true) return <Frame>
    <ActivityOperations key={activity.id} activity={activity} onChanged={query.retry} onDeleted={onDeleted} renderCatalogHeader={deleteAction => {
      const editAction = access.canDo('ACTIVITY_UPDATE') && <ButtonLink tone={embedded ? 'secondary' : 'primary'} to={`/admin/activities/${activity.id}/edit`}>Chỉnh sửa</ButtonLink>
      return embedded
        ? (editAction || deleteAction) && <div className={styles.actions}>{editAction}{deleteAction}</div>
        : <PageHeader title={activity.name} actions={<>
          <ButtonLink tone="secondary" to="/admin/activities">Danh mục hoạt động</ButtonLink>
          {editAction}
          {deleteAction}
        </>} />
    }} />
    <Panel title="Thông tin hoạt động dùng chung"><RecordFacts entries={[
      ['Mã hoạt động', activity.code],
      ['Nhóm hoạt động', activity.category ? (activityCategoryLabels[activity.category] ?? activity.category) : 'Chưa phân nhóm'],
      ['Sức chứa mặc định', activity.capacity ?? 'Chưa cấu hình'],
      ['Nhân viên phụ trách mặc định', `${activity.requiredStaffCount ?? 1} nhân viên`],
      ['Giá tham chiếu', activity.price == null ? 'Chưa cấu hình' : `${activity.price.toLocaleString('vi-VN')} ${activity.currencyCode ?? 'VND'}`],
      ['Mô tả', activity.description || 'Chưa có mô tả'],
    ]} /><p>Giờ và địa điểm phục vụ được chọn khi lập chương trình cho chuyến khởi hành.</p></Panel>
  </Frame>
  return <Frame>{!embedded && <PageHeader title={activity?.name ?? 'Chi tiết hoạt động'}  actions={<><ButtonLink tone="secondary" to="/admin/activities">Danh sách hoạt động</ButtonLink></>} />}<ActivityState {...query} />
    {activity && <><div className={styles.detailLayout}><Panel title="Thông tin hoạt động"><RecordFacts entries={[
      ['Mã hoạt động', activity.code], ['Trạng thái', <Badge label={activityStatusLabels[activity.status] ?? activity.status} tone={activity.status === 'CANCELLED' ? 'error' : activity.status === 'IN_PROGRESS' ? 'info' : activity.status === 'COMPLETED' ? 'success' : 'neutral'} />],
      ['Thời gian', `${activityTime(activity.startTime)} → ${activityTime(activity.endTime)}`], ['Địa điểm', [activity.deckName||(activity.deckNumber!=null?`Boong ${activity.deckNumber}`:null),activity.cabinNumber?`Cabin ${activity.cabinNumber}`:null].filter(Boolean).join(' · ') || 'Chưa có địa điểm được liên kết'],
      ['Mô tả địa điểm', activity.location || 'Chưa có mô tả'],
      ['Sức chứa', activity.capacity], ['Giá tham gia', activity.price === null ? 'Chưa cấu hình' : `${activity.price.toLocaleString('vi-VN')} ${activity.currencyCode ?? 'VND'}`], ['Mô tả', activity.description || 'Chưa có mô tả'],
    ]} />{activity.cruiseId?<ButtonLink tone="secondary" to={`/admin/cruises/${activity.cruiseId}`}>Xem chuyến khởi hành</ButtonLink>:<p>Hoạt động nguồn dùng để lập chương trình chuyến đi.</p>}</Panel><aside className={styles.actionRail}><ActivityOperations activity={activity} onChanged={query.retry} onDeleted={onDeleted} /></aside></div><ActivityRelated activity={activity} /></>}
  </Frame>
}
