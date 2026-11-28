import { useCallback, useState } from 'react'
import { useSearchParams } from 'react-router'
import { useReadQuery } from '@/shared/api'
import {Empty,Field,Notice,PageHeader} from '@/shared/ui'
import { activityApi } from '../api/activity-api'
import { registrationContextApi } from '../api/registration-context-api'
import { ActivityFrame, ActivityState } from '../components/ActivityUI'
import styles from '../components/RegistrationWorkspace.module.css'
import { RegistrationPanel } from '../components/RegistrationPanel'
export function ActivityRegistrationPage() {
  const [params] = useSearchParams()
  const [kind, setKind] = useState<'activities' | 'excursions'>(params.has('excursionId') ? 'excursions' : 'activities')
  const [id, setId] = useState(params.get('excursionId') ?? params.get('activityId') ?? '')
  const choices = useReadQuery('registration-choices:' + kind, useCallback(async (signal: AbortSignal) => kind === 'activities' ? (await activityApi.list(signal)).filter(item=>item.cruiseId!==null).map(item => ({ id: item.id, name: item.name })) : registrationContextApi.list(signal), [kind]))
  const detail = useReadQuery('registration-context:' + kind + id, useCallback(async (signal: AbortSignal) => !id ? null : kind === 'activities' ? activityApi.get(id, signal) : registrationContextApi.get(id, signal), [kind, id]))
  return <ActivityFrame>
    <PageHeader title="Đăng ký và điểm danh" />
    <div className={styles.workspace}>
      <section className={styles.selection} aria-label="Chọn lịch tham gia">
        <Field htmlFor="registration-kind" label="Nội dung tham gia">
          <select id="registration-kind" value={kind} onChange={event => { setKind(event.target.value as typeof kind); setId('') }}>
            <option value="activities">Hoạt động trên tàu</option><option value="excursions">Tour trên bờ</option>
          </select>
        </Field>
        <Field htmlFor="registration-target" label={kind === 'activities' ? 'Lịch hoạt động' : 'Chuyến tham quan'}>
          <select id="registration-target" value={id} disabled={choices.loading || Boolean(choices.error)} onChange={event => setId(event.target.value)}>
            <option value="">{kind === 'activities' ? 'Chọn hoạt động' : 'Chọn tour'}</option>
            {id && !choices.data?.some(item => item.id === id) && <option value={id}>Nội dung từ liên kết</option>}
            {choices.data?.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
          </select>
        </Field>
      </section>
      <ActivityState {...choices} />
      {id && <ActivityState {...detail} />}
      <div className={styles.records}>
        {!id && <Empty title="Chọn lịch tham gia"><p>Chọn hoạt động hoặc tour để xem đăng ký và điểm danh.</p></Empty>}
        {detail.data && !detail.data.cruiseId && <Notice title="Nội dung chưa gắn với chuyến">Chọn lịch hoạt động hoặc tour thuộc một chuyến khởi hành để xử lý đăng ký.</Notice>}
        {detail.data?.cruiseId && <RegistrationPanel key={kind + id} context={{ kind, id: detail.data.id, cruiseId: detail.data.cruiseId, status: detail.data.status, startTime: detail.data.startTime, endTime: detail.data.endTime }} />}
      </div>
    </div>
  </ActivityFrame>
}
