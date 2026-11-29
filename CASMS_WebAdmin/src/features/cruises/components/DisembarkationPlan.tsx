import { Changes } from '@/shared/ui/form-change-context'
import { useContext, useCallback, useId, useRef, useState } from 'react'
import { apiRequest, useReadQuery } from '@/shared/api'
import { useSessionAccess } from '@/shared/auth'
import { journeyTime, SHIP_TIME_ZONE, validTimeZone, wallTimeToInstant, zonedInput } from '@/shared/lib/journey-time'
import { Badge, Button, Field, Loading, Notice, Panel, useFormChanges, UnsavedForms } from '@/shared/ui'
import styles from './ManagerWorkspace.module.css'

type Plan = {
  stopId: string
  portName: string
  timeZone: string | null
  arrival: string
  scheduledEnd: string
  startsAt: string | null
  durationMinutes: number | null
  endsAt: string | null
  revision: number
  canEdit: boolean
  needsUpdate: boolean
  expectedPassengerCount: number | null
}

export function DisembarkationPlan(props: {cruiseId:string}) {
  const managed=useContext(Changes)
  return managed?<DisembarkationContent {...props}/>:<UnsavedForms><DisembarkationContent {...props}/></UnsavedForms>
}
function DisembarkationContent({ cruiseId }: { cruiseId: string }) {
  const path = `/cruise/${encodeURIComponent(cruiseId)}/disembarkation`
  const query = useReadQuery(
    path,
    useCallback(signal => apiRequest<Plan | null>(path, { signal }), [path]),
  )
  return (
    <Panel
      title="Kế hoạch trả khách ở cảng cuối"
      subtitle=""
    >
      {query.loading && <Loading label="Đang tải khung trả khách…" />}
      {query.error && (
        <Notice title="Chưa tải được khung trả khách" tone="error">
          <Button tone="secondary" onClick={query.retry}>
            Tải lại
          </Button>
        </Notice>
      )}
      {!query.loading && !query.error && !query.data && <p>Cần có cảng kết thúc trong lịch của tour.</p>}
      {query.data && (
        <PlanForm
          key={`${query.data.stopId}:${query.data.arrival}:${query.data.revision}`}
          plan={query.data}
          path={path}
          onSaved={query.retry}
        />
      )}
    </Panel>
  )
}

function PlanForm({ plan, path, onSaved }: { plan: Plan; path: string; onSaved: () => void }) {
  const access = useSessionAccess()
  const operator = access.roles.includes('OPERATIONS_MANAGER') && access.has('CRUISE_VALIDATE')
  const zone = validTimeZone(plan.timeZone) ? plan.timeZone : null
  const id = useId()
  const arrival = Date.parse(plan.arrival)
  const endLimit = Date.parse(plan.scheduledEnd)
  const arrivalWall = zone && Number.isFinite(arrival) ? zonedInput(plan.arrival, zone).slice(0, 16) : ''
  const endLimitWall = zone && Number.isFinite(endLimit) ? zonedInput(plan.scheduledEnd, zone).slice(0, 16) : ''
  const availableMinutes = Number.isFinite(arrival) && Number.isFinite(endLimit) && endLimit > arrival
    ? Math.floor((endLimit - arrival) / 60_000)
    : 0
  const [start, setStart] = useState(plan.startsAt && zone ? zonedInput(plan.startsAt, zone).slice(0, 16) : '')
  const [minutes, setMinutes] = useState(plan.durationMinutes?.toString() ?? '')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const lock = useRef(false)
  const originalStart=plan.startsAt&&zone?zonedInput(plan.startsAt,zone).slice(0,16):''
  useFormChanges(start!==originalStart||minutes!==(plan.durationMinutes?.toString()??''),busy)
  let startsAt = ''
  let fieldError = ''
  if (zone && start) {
    try {
      startsAt = wallTimeToInstant(start, zone)
    } catch (cause) {
      fieldError = cause instanceof Error ? cause.message : 'Kiểm tra lại ngày giờ.'
    }
  }
  const duration = Number(minutes)
  const finish = Date.parse(startsAt) + duration * 60_000
  const valid =
    startsAt &&
    Number.isSafeInteger(duration) &&
    duration > 0 &&
    Date.parse(startsAt) >= arrival &&
    finish <= endLimit
  const changed = Date.parse(startsAt) !== Date.parse(plan.startsAt ?? '') || duration !== plan.durationMinutes
  const display = (time: string | null | undefined) => {
    if (!time || !Number.isFinite(Date.parse(time))) return 'Chưa xác định'
    return zone ? journeyTime(time, zone) : `${journeyTime(time, 'UTC')} UTC`
  }

  return (
    <div className={styles.disembarkationBlock}>

      <div className={styles.disembarkationHeader}>
        <div>
          <strong>{plan.portName}</strong>
          <span className={styles.sectionMeta}>
            {plan.expectedPassengerCount != null ? `${plan.expectedPassengerCount} khách dự kiến` : 'Chưa ghi nhận số khách'}
          </span>
        </div>
        <Badge
          label={
            plan.startsAt && plan.endsAt
              ? 'Đã thiết lập khung trả khách'
              : plan.needsUpdate
                ? 'Cần cập nhật lại'
                : 'Chưa có khung giờ trả khách'
          }
          tone={plan.startsAt && plan.endsAt ? 'success' : 'warning'}
        />
      </div>

      <div className={styles.disembarkationMetrics3Col}>
        <div className={styles.disembarkationMetricItem}>
          <span>Giờ tàu cập cảng cuối</span>
          <strong>{display(plan.arrival)}</strong>
        </div>
        <div className={styles.disembarkationMetricItem}>
          <span>Giờ kết thúc chuyến dự kiến</span>
          <strong>{display(plan.scheduledEnd)}</strong>
        </div>
        <div className={styles.disembarkationMetricItem}>
          <span>Khung trả khách đã lưu</span>
          <strong>
            {plan.startsAt && plan.endsAt
              ? `${display(plan.startsAt)} – ${display(plan.endsAt)}`
              : plan.needsUpdate
                ? 'Lịch cảng đã thay đổi, cần lập lại'
                : 'Chưa lưu giờ bắt đầu và thời lượng trả khách'}
          </strong>
        </div>
      </div>

      {(!plan.startsAt || plan.needsUpdate) && !plan.canEdit && <p className={styles.sectionMeta}>
        {operator ? 'Khung trả khách hiện chỉ xem ở trạng thái chuyến này.' : 'Khung trả khách do Quản lý vận hành thiết lập; theo dõi trạng thái tại đây.'}
      </p>}
      <p className={styles.sectionMeta}>
        Múi giờ cảng:{' '}
        {zone === SHIP_TIME_ZONE
          ? 'Giờ Việt Nam (UTC+7)'
          : zone
            ? `Giờ địa phương (${zone})`
            : 'chưa xác định múi giờ cảng'}.
      </p>

      {plan.canEdit && !zone && <p>Cập nhật múi giờ của cảng trước khi lập khung trả khách.</p>}
      {plan.canEdit && zone && (
        <form
          noValidate
          onSubmit={async event => {
            event.preventDefault()
            if (!valid || !changed || lock.current) return
            lock.current = true
            setBusy(true)
            setError('')
            try {
              await apiRequest(path, {
                method: 'PUT',
                body: {
                  stopId: plan.stopId,
                  expectedArrival: plan.arrival,
                  expectedRevision: plan.revision,
                  startsAt,
                  durationMinutes: duration,
                },
              })
              onSaved()
            } catch (cause) {
              setError(cause instanceof Error ? cause.message : 'Chưa lưu được khung trả khách.')
            } finally {
              lock.current = false
              setBusy(false)
            }
          }}
        >
          <div className={styles.disembarkationFormRow}>
            <div className={styles.disembarkationStartField}>
              <Field htmlFor={id + '-start'} label="Bắt đầu trả khách *" hint="Theo giờ cập cảng cuối." error={fieldError}>
                <input
                  id={id + '-start'}
                  type="datetime-local"
                  step={60}
                  min={arrivalWall || undefined}
                  max={endLimitWall || undefined}
                  value={start}
                  required
                  disabled={busy}
                  onChange={event => setStart(event.target.value)}
                />
              </Field>
            </div>
            <div className={styles.disembarkationMinutesField}>
              <Field htmlFor={id + '-minutes'} label="Thời lượng (phút) *" hint={availableMinutes > 0 ? `Tối đa ${availableMinutes} phút.` : undefined}>
                <input
                  id={id + '-minutes'}
                  type="number"
                  min="1"
                  max={availableMinutes > 0 ? availableMinutes : undefined}
                  step="1"
                  value={minutes}
                  required
                  disabled={busy}
                  onChange={event => setMinutes(event.target.value)}
                />
              </Field>
            </div>
          </div>
          {valid ? (
            <p className={styles.sectionMeta} aria-live="polite">
              Dự kiến hoàn tất lúc <strong>{display(new Date(finish).toISOString())}</strong>.
            </p>
          ) : (
            startsAt &&
            minutes && <p className={styles.sectionMeta}>Chọn khung trả khách nằm trong thời gian từ lúc cập cảng đến khi kết thúc lịch.</p>
          )}
          <div className={styles.sectionActions}>
            <Button type="submit" autoWidth busy={busy} disabled={!valid || !changed}>
              Lưu khung trả khách
            </Button>
          </div>
          {error && (
            <Notice title="Chưa lưu được khung trả khách" tone="error">
              {error}
              <p>Nếu lịch đã thay đổi hoặc kết quả lưu chưa rõ, tải lại kế hoạch để đối chiếu trước khi gửi tiếp.</p>
              <Button type="button" tone="secondary" disabled={busy} onClick={()=>{
                if(window.confirm('Tải kế hoạch mới nhất và bỏ các mốc giờ đang nhập?'))onSaved()
              }}>Tải lại kế hoạch</Button>
            </Notice>
          )}
        </form>
      )}
    </div>
  )
}
