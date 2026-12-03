import { Badge, ButtonLink, DataTable } from '@/shared/ui'
import { SHIP_TIME_ZONE, zonedInput } from '@/shared/lib/journey-time'
import { routes } from '@/shared/routing'
import { activityStatusLabels, activityTime, type Activity } from '../model/activity'
import styles from './ActivitySchedule.module.css'

type CruiseIdentity = { code: string; name: string; departure: string }

export function ActivitySchedule({ items, cruises }: { items: readonly Activity[]; cruises: ReadonlyMap<string, CruiseIdentity> }) {
  const groups = new Map<string, Activity[]>()
  for (const item of [...items].sort((a, b) => Date.parse(a.startTime) - Date.parse(b.startTime))) {
    const day = Number.isFinite(Date.parse(item.startTime)) ? zonedInput(item.startTime, SHIP_TIME_ZONE).slice(0, 10) : ''
    groups.set(day, [...(groups.get(day) ?? []), item])
  }
  return <div className={styles.schedule}>
    <p className={styles.zone}>Giờ tàu (UTC+7)</p>
    {[...groups].map(([day, activities]) => <section key={day} className={styles.day}>
      <h2>{day ? new Intl.DateTimeFormat('vi-VN', { timeZone: SHIP_TIME_ZONE, weekday: 'long', day: '2-digit', month: '2-digit', year: 'numeric' }).format(new Date(`${day}T00:00:00+07:00`)) : 'Chưa có ngày hợp lệ'}</h2>
      <DataTable label={`Lịch hoạt động ${day}`} numericColumns={[3]} headers={['Thời gian', 'Hoạt động / Chuyến', 'Địa điểm', 'Sức chứa', 'Trạng thái', 'Thao tác']}>
        {activities.map(item => {
          const cruise = item.cruiseId ? cruises.get(item.cruiseId) : undefined
          return <tr key={item.id}>
            <td className={styles.time}><time dateTime={item.startTime}>{clock(item.startTime)}</time><small>đến <time dateTime={item.endTime}>{sameDay(item.startTime, item.endTime) ? clock(item.endTime) : activityTime(item.endTime)}</time></small></td>
            <td><ButtonLink tone="text" size="compact" to={item.cruiseId ? routes.asm.programs.activity(item.cruiseId, item.id) : routes.asm.catalog.activities.detail(item.id)}>{item.name}</ButtonLink><small>{item.code}</small><small>{cruise ? `${cruise.code} — ${cruise.name}` : 'Chưa gắn chuyến'}</small></td>
            <td>{item.location || 'Chưa xác định'}</td>
            <td data-numeric>{item.capacity}</td>
            <td><Badge label={activityStatusLabels[item.status] ?? 'Chưa xác định'} tone={item.status === 'CANCELLED' ? 'error' : item.status === 'COMPLETED' ? 'success' : item.status === 'IN_PROGRESS' ? 'info' : 'neutral'} /></td>
            <td>{item.cruiseId && <ButtonLink tone="text" size="compact" to={routes.asm.preparation.program(item.cruiseId, { programKind: 'activities' })}>Chương trình chuyến</ButtonLink>}</td>
          </tr>
        })}
      </DataTable>
    </section>)}
  </div>
}

function clock(value: string) {
  return Number.isFinite(Date.parse(value)) ? new Intl.DateTimeFormat('vi-VN', { timeZone: SHIP_TIME_ZONE, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(value)) : 'Chưa có giờ hợp lệ'
}
function sameDay(start: string, end: string) {
  return Number.isFinite(Date.parse(start)) && Number.isFinite(Date.parse(end)) && zonedInput(start, SHIP_TIME_ZONE).slice(0, 10) === zonedInput(end, SHIP_TIME_ZONE).slice(0, 10)
}
