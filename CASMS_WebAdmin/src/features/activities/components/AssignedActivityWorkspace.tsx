import { useState } from 'react'
import { useReadQuery } from '@/shared/api'
import { useSessionAccess } from '@/shared/auth'
import { routes } from '@/shared/routing'
import { Badge, Button, ButtonLink, Empty, Field, PageHeader } from '@/shared/ui'
import { activityApi } from '../api/activity-api'
import { activityStatusLabels, activityTime } from '../model/activity'
import { ActivityFrame, ActivityState } from './ActivityUI'
import styles from '@/shared/ui/AssignedTasks.module.css'

type ActivityFilter = 'active' | 'COMPLETED' | 'all'
const activityFilters: [ActivityFilter, string][] = [['active', 'Chưa hoàn thành'], ['COMPLETED', 'Đã hoàn thành'], ['all', 'Tất cả']]
const activityTone = (status: string): 'info' | 'success' | 'warning' | 'neutral' =>
  status === 'IN_PROGRESS' ? 'info' : status === 'COMPLETED' ? 'success' : status === 'CANCELLED' ? 'neutral' : 'warning'

export function AssignedActivityWorkspace() {
  const access = useSessionAccess()
  const query = useReadQuery(`assigned-activities:${access.userId}`, activityApi.list)
  const cruises = useReadQuery(`assigned-activity-cruises:${access.userId}`, activityApi.cruises)
  const [search, setSearch] = useState('')
  const [filter, setFilter] = useState<ActivityFilter>('active')
  const term = search.trim().toLocaleLowerCase('vi')
  const allRows = [...(query.data ?? [])].sort((a, b) => {
    const priority = (status: string) => status === 'IN_PROGRESS' ? 0 : status === 'COMPLETED' || status === 'CANCELLED' ? 2 : 1
    return priority(a.status) - priority(b.status) || Date.parse(a.startTime) - Date.parse(b.startTime)
  })
  const matchesFilter = (status: string, target: ActivityFilter) =>
    target === 'all' || (target === 'active' ? !['COMPLETED', 'CANCELLED'].includes(status) : status === target)
  const rows = allRows.filter(item => matchesFilter(item.status, filter)
    && (!term || [item.name, item.location, item.code].some(text => text?.toLocaleLowerCase('vi').includes(term))))
  return <ActivityFrame>
    <PageHeader title="Hoạt động được phân công" actions={<Button tone="secondary" size="compact" autoWidth onClick={() => { query.retry(); cruises.retry() }}>Tải lại lịch</Button>} />
    <section className={styles.workspace} aria-label="Lịch hoạt động được giao">
      <div className={styles.filters}><Field htmlFor="assigned-activity-search" label="Tìm hoạt động hoặc địa điểm"><input id="assigned-activity-search" type="search" value={search} placeholder="Tên hoạt động, địa điểm…" onChange={event => setSearch(event.target.value)} /></Field></div>
      <div className={styles.views} role="group" aria-label="Lọc trạng thái hoạt động">{activityFilters.map(([value, label]) => <button key={value} type="button" aria-pressed={filter === value} onClick={() => setFilter(value)}>{label}{query.data && !query.error && !query.loading && <span>{allRows.filter(item => matchesFilter(item.status, value)).length}</span>}</button>)}</div>
      <ActivityState {...query} />
      {!query.loading && !query.error && !rows.length && <Empty title={allRows.length ? 'Không có hoạt động phù hợp' : 'Bạn chưa được phân công hoạt động'}>{allRows.length ? <Button tone="secondary" size="compact" autoWidth onClick={() => { setSearch(''); setFilter('all') }}>Xem tất cả hoạt động</Button> : 'Lịch thực hiện sẽ xuất hiện khi bộ phận điều phối giao hoạt động cho bạn.'}</Empty>}
      {!query.loading && !query.error && rows.length > 0 && <ol className={styles.tasks}>
        {rows.map(item => <li key={item.id} data-progress={item.status === 'IN_PROGRESS' ? 'current' : undefined}>
          <div className={styles.time}><span>Bắt đầu · giờ Việt Nam</span><strong>{activityTime(item.startTime)}</strong><small>Đến {activityTime(item.endTime)}</small></div>
          <div className={styles.content}><div className={styles.taskHeading}><h2>{item.name}</h2><Badge label={activityStatusLabels[item.status] ?? 'Cần kiểm tra trạng thái'} tone={activityTone(item.status)} /></div>
            <p className={styles.context}>{cruises.data?.find(cruise => cruise.cruiseId === item.cruiseId)?.cruiseName ?? (cruises.loading ? 'Đang tải tên chuyến…' : 'Chưa đọc được tên chuyến')}</p>
            <dl><div><dt>Địa điểm</dt><dd>{item.location || 'Chưa ghi địa điểm'}</dd></div><div><dt>Boong / cabin</dt><dd>{[item.deckName || (item.deckNumber != null ? `Boong ${item.deckNumber}` : ''), item.cabinNumber ? `Cabin ${item.cabinNumber}` : ''].filter(Boolean).join(' · ') || 'Chưa ghi nhận'}</dd></div></dl>
          </div>
          <div className={styles.action}><ButtonLink autoWidth tone={item.status === 'IN_PROGRESS' ? 'primary' : 'secondary'} to={routes.onboardStaff.activities.detail(item.id)}>{item.status === 'IN_PROGRESS' ? 'Điểm danh hành khách' : 'Xem nhiệm vụ'}</ButtonLink></div>
        </li>)}
      </ol>}
    </section>
  </ActivityFrame>
}
