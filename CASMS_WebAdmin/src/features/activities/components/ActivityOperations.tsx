import { useCallback, useRef, useState, type ReactNode } from 'react'
import { useNavigate, useParams, useSearchParams } from 'react-router'
import { ApiError, apiRequest } from '@/shared/api'
import { useSessionAccess } from '@/shared/auth'
import { mutationOutcomeUnknown } from '@/shared/lib/mutation-outcome'
import { SHIP_TIME_ZONE, zonedInput } from '@/shared/lib/journey-time'
import { cruiseContextReturn } from '@/shared/lib/cruise-context'
import { routes } from '@/shared/routing'
import { Button, ButtonLink, Field, Modal, Notice, Panel } from '@/shared/ui'
import { DateTime24Field } from '@/shared/components/DateTime24Field'
import {
  createPendingProgramRemoval,
  evaluateProgramRemovalReadback,
  extractAffectedPackages,
  formatProgramRemovalError,
  loadPendingProgramRemoval,
  savePendingProgramRemoval,
  type AffectedPackage,
  type PendingProgramRemoval,
} from '@/shared/lib/program-removal'
import { activityApi, type ActivityCatalogEntry } from '../api/activity-api'
import { activityActions } from '../model/activity-actions'
import type { Activity, Availability } from '../model/activity'
import styles from './Activities.module.css'
import { useActivityProgramAccess } from '../model/useActivityProgramAccess'
const labels = { open: 'Mở đăng ký', start: 'Bắt đầu hoạt động', complete: 'Hoàn thành hoạt động', cancel: 'Hủy hoạt động', delete: 'Xóa hoạt động chưa sử dụng' }
export function ActivityOperations({ activity, availability, availabilityLoading = false, availabilityError, onChanged, onDeleted, renderCatalogHeader }: {
  activity: Activity | ActivityCatalogEntry
  availability?: Availability | null
  availabilityLoading?: boolean
  availabilityError?: unknown
  onChanged: () => void
  onDeleted?: () => void
  renderCatalogHeader?: (deleteAction: ReactNode) => ReactNode
}) {
  const { cruiseId: pathCruiseId } = useParams()
  const [search] = useSearchParams()
  const currentReturn = pathCruiseId ? cruiseContextReturn(search.get('returnTo'), pathCruiseId, '/asm/programs') : null
  const access = useSessionAccess(), navigate = useNavigate(), lock = useRef(false)
  const [action, setAction] = useState<keyof typeof labels | null>(null), [busy, setBusy] = useState(false), [error, setError] = useState('')
  const [affectedPackages, setAffectedPackages] = useState<AffectedPackage[]>([])
  const [weatherOpen, setWeatherOpen] = useState(false)
  const [weatherLocation, setWeatherLocation] = useState('')
  const [weatherMeeting, setWeatherMeeting] = useState('')
  const [weatherStart, setWeatherStart] = useState('')
  const [weatherEnd, setWeatherEnd] = useState('')
  const [weatherReason, setWeatherReason] = useState('')
  const [weatherNotice, setWeatherNotice] = useState('')
  const occurrence = activity.catalogEntry === true ? null : activity
  const cruiseId = occurrence?.cruiseId ?? null
  const isCruiseActivity = Boolean(occurrence && cruiseId)
  const programAccess = useActivityProgramAccess(cruiseId, !occurrence)
  const [pendingRemoval, setPendingRemoval] = useState<PendingProgramRemoval | null>(() =>
    isCruiseActivity && cruiseId ? loadPendingProgramRemoval(access.userId, cruiseId, 'ACTIVITY', activity.id) : null,
  )
  const updatePendingRemoval = useCallback((next: PendingProgramRemoval | null) => {
    setPendingRemoval(next)
    if (isCruiseActivity && cruiseId) {
      savePendingProgramRemoval(access.userId, cruiseId, 'ACTIVITY', activity.id, next)
    }
  }, [access.userId, activity.id, cruiseId, isCruiseActivity])
  const [reconcilingRemoval, setReconcilingRemoval] = useState(false)
  const inPreparation = Boolean(
    occurrence && (
      availability?.cruiseStatus === 'DRAFT'
      || availability?.lifecycleBlocker === 'CRUISE_IN_PREPARATION'
      || availability?.canManageLifecycle === false
    ),
  )
  const operationalPhaseReady = Boolean(
    occurrence
    && !availabilityLoading
    && !availabilityError
    && availability
    && availability.canManageLifecycle !== false
    && availability.cruiseStatus !== 'DRAFT',
  )
  const canDelete = !occurrence || occurrence.status === 'PLANNED'
  const canWeatherReschedule = Boolean(
    occurrence &&
    operationalPhaseReady &&
    ['PLANNED', 'OPEN', 'FULL', 'IN_PROGRESS'].includes(occurrence.status) &&
    access.roles.some(role => ['ACTIVITY_SERVICE_MANAGER', 'ONBOARD_STAFF', 'OPERATIONS_MANAGER', 'SHIP_MANAGER', 'ADMIN'].includes(role)),
  )
  const lifecycle = occurrence && operationalPhaseReady ? activityActions(occurrence, undefined, availability ?? undefined) : []
  const allowed = (action: keyof typeof labels) => access.canDo(action === 'delete' ? 'ACTIVITY_UPDATE' : 'ACTIVITY_LIFECYCLE') && (action === 'delete' ? canDelete && programAccess.editable : operationalPhaseReady && lifecycle.includes(action))
  function openWeatherModal() {
    if (!occurrence) return
    setWeatherLocation(occurrence.location ?? '')
    setWeatherMeeting('')
    setWeatherStart(occurrence.startTime ? zonedInput(occurrence.startTime, SHIP_TIME_ZONE).slice(0, 16) : '')
    setWeatherEnd(occurrence.endTime ? zonedInput(occurrence.endTime, SHIP_TIME_ZONE).slice(0, 16) : '')
    setWeatherReason('')
    setError('')
    setWeatherOpen(true)
  }
  async function submitWeatherReschedule() {
    if (!occurrence || lock.current || !weatherLocation.trim() || !weatherReason.trim()) return
    if (weatherStart && weatherEnd && weatherEnd <= weatherStart) {
      setError('Giờ kết thúc mới phải sau giờ bắt đầu mới.')
      return
    }
    lock.current = true; setBusy(true); setError('')
    try {
      const res = await activityApi.weatherReschedule(occurrence.id, {
        newLocation: weatherLocation,
        newMeetingPoint: weatherMeeting || null,
        newStartTime: weatherStart || null,
        newEndTime: weatherEnd || null,
        reason: weatherReason,
      })
      setWeatherOpen(false)
      setWeatherNotice(`Đã dời lịch hoạt động sang "${res.newLocation}" và gửi thông báo tới ${res.notifiedPassengerCount} hành khách.`)
      onChanged()
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Chưa dời lịch được hoạt động.')
    } finally {
      lock.current = false; setBusy(false)
    }
  }
  async function reconcilePendingActivityRemoval() {
    if (!isCruiseActivity || !cruiseId || !pendingRemoval || reconcilingRemoval || lock.current) return
    lock.current = true
    setReconcilingRemoval(true)
    setError('')
    try {
      const rows = await apiRequest<unknown>(`/cruise-plans/${encodeURIComponent(cruiseId)}/activities`)
      const verdict = evaluateProgramRemovalReadback(pendingRemoval, rows)
      if (verdict.outcome === 'CONFIRMED_REMOVED') {
        updatePendingRemoval(null)
        setAction(null)
        onChanged()
        if (onDeleted) onDeleted()
        else navigate(currentReturn ?? routes.asm.programs.list())
      } else if (verdict.outcome === 'STILL_PRESENT') {
        updatePendingRemoval({ ...pendingRemoval, status: 'STILL_PRESENT' })
        programAccess.retry()
        onChanged()
        setError('Hoạt động vẫn còn trong chương trình chuyến. Tải lại phiên bản mới nhất trước khi xác nhận gỡ lại.')
      } else {
        setError(verdict.reason)
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Chưa thể đối chiếu danh sách hoạt động từ máy chủ. Giữ khóa thao tác gỡ.')
    } finally {
      lock.current = false
      setReconcilingRemoval(false)
    }
  }

  async function confirm() {
    if (!action || lock.current || !allowed(action)) return
    if (action === 'delete' && isCruiseActivity) {
      if (pendingRemoval) {
        setError('Thao tác gỡ hoạt động trước đó chưa rõ kết quả. Vui lòng đối chiếu dữ liệu từ máy chủ trước khi thực hiện tiếp.')
        return
      }
      if (!cruiseId || typeof programAccess.cruiseRevision !== 'number' || programAccess.loading || programAccess.error || programAccess.stale) {
        setError('Chưa xác minh được phiên bản chuyến khởi hành hiện tại để gỡ hoạt động. Tải lại trước khi thao tác.')
        return
      }
    }
    lock.current = true; setBusy(true); setError(''); setAffectedPackages([])
    try {
      if (action === 'delete') {
        if (isCruiseActivity && cruiseId && typeof programAccess.cruiseRevision === 'number') {
          const removalIntent = createPendingProgramRemoval({
            userId: access.userId ?? '',
            cruiseId,
            kind: 'ACTIVITY',
            targetId: activity.id,
            targetName: activity.name,
            expectedRevision: programAccess.cruiseRevision,
          })
          savePendingProgramRemoval(access.userId, cruiseId, 'ACTIVITY', activity.id, removalIntent)
          try {
            await activityApi.removeFromCruise(cruiseId, activity.id, programAccess.cruiseRevision)
            updatePendingRemoval(null)
            setAction(null)
            onChanged()
            if (onDeleted) onDeleted()
            else navigate(currentReturn ?? routes.asm.programs.list())
          } catch (cause) {
            if (cause instanceof ApiError) {
              setAffectedPackages(extractAffectedPackages(cause.details))
              setError(formatProgramRemovalError(cause.code, cause.message || 'Không thể gỡ hoạt động khỏi chuyến.'))
            } else {
              setError(cause instanceof Error ? cause.message : 'Không thể gỡ hoạt động khỏi chuyến.')
            }
            if (mutationOutcomeUnknown(cause)) {
              updatePendingRemoval(removalIntent)
            } else {
              updatePendingRemoval(null)
            }
            if (cause instanceof ApiError && cause.code === 'STALE_REVISION') {
              programAccess.retry()
              onChanged()
            }
          }
        } else {
          // Master activity catalogue deletion remains unchanged (DELETE /activities/{id}).
          await activityApi.remove(activity.id)
          setAction(null)
          if (onDeleted) onDeleted()
          else navigate(currentReturn ?? routes.asm.catalog.activities.list())
        }
      } else {
        // Operational lifecycle transitions (open/start/complete/cancel) remain unchanged.
        await activityApi.lifecycle(activity.id, action)
        onChanged()
        setAction(null)
      }
    }
    catch (reason) { setError(reason instanceof Error ? reason.message : 'Chưa thực hiện được thay đổi.') }
    finally { lock.current = false; setBusy(false) }
  }
  const canUpdate = access.canDo('ACTIVITY_UPDATE') && programAccess.editable
  const canManageLifecycle = access.canDo('ACTIVITY_LIFECYCLE') && operationalPhaseReady
  const deleteLabel = isCruiseActivity ? 'Gỡ hoạt động khỏi chuyến' : labels.delete
  const deleteNote = isCruiseActivity
    ? 'Gỡ hoạt động khỏi chương trình chuyến khởi hành hiện tại (không xóa hoạt động mẫu gốc). Bị chặn nếu hoạt động đang nằm trong gói dịch vụ, đã có quyền lợi khách mua hoặc nhà cung cấp xác nhận.'
    : 'Chỉ xóa hoạt động chưa có đăng ký và chưa được tham chiếu.'
  function openAction(item: keyof typeof labels) {
    setAction(item)
    setError('')
    setAffectedPackages([])
  }
  const deleteAction = canUpdate && canDelete && (
    <Button
      tone="danger"
      disabled={busy || Boolean(pendingRemoval) || (isCruiseActivity && typeof programAccess.cruiseRevision !== 'number')}
      onClick={() => openAction('delete')}
    >
      {deleteLabel}
    </Button>
  )

  return <>
    {weatherNotice && <Notice title="Đã điều chỉnh lịch hoạt động" tone="success">{weatherNotice}</Notice>}
    {pendingRemoval && !action && (
      <Notice title="Chưa xác nhận được kết quả gỡ hoạt động" tone="warning">
        <p>
          {pendingRemoval.status === 'STILL_PRESENT'
            ? <>Hoạt động <strong>{pendingRemoval.targetName}</strong> vẫn còn trong chương trình chuyến sau lần đối chiếu gần nhất. Tải lại phiên bản mới nhất trước khi xác nhận gỡ lại.</>
            : <>Kết nối bị gián đoạn khi gỡ hoạt động <strong>{pendingRemoval.targetName}</strong> khỏi chuyến (phiên bản dự kiến: {pendingRemoval.expectedRevision}). Thao tác gỡ đang được tạm khóa cho đến khi đối chiếu xong danh sách hoạt động từ máy chủ.</>}
        </p>
        {error && <p>{error}</p>}
        <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', marginTop: '8px' }}>
          <Button size="compact" tone="secondary" busy={reconcilingRemoval} onClick={() => void reconcilePendingActivityRemoval()}>
            Đối chiếu lại từ máy chủ
          </Button>
          {pendingRemoval.status === 'STILL_PRESENT' && (
            <Button size="compact" tone="text" onClick={() => { updatePendingRemoval(null); setError('') }}>
              Đóng cảnh báo (đã xác nhận còn trên chuyến)
            </Button>
          )}
        </div>
      </Notice>
    )}
    {programAccess.reason && <Notice title="Quyền sửa chương trình"><p>{programAccess.reason}</p><Button tone="secondary" onClick={programAccess.retry}>Kiểm tra lại quyền sửa</Button></Notice>}
    {renderCatalogHeader ? renderCatalogHeader(deleteAction) : (canUpdate || canManageLifecycle || canWeatherReschedule || inPreparation) && <Panel title={inPreparation ? 'Chuẩn bị hoạt động' : 'Điều hành hoạt động'}>
      {inPreparation && <Notice title="Chuyến đang trong giai đoạn chuẩn bị">Hoạt động đang được cấu hình cho chương trình chuyến. Không cần mở đăng ký hay vận hành hành khách ở bước này.</Notice>}
      <div className={styles.actions}>
        {occurrence?.status === 'PLANNED' && canUpdate && <ButtonLink tone="secondary" to={occurrence.cruiseId ? routes.asm.programs.activityEdit(occurrence.cruiseId, activity.id, { ...Object.fromEntries(search.entries()), returnTo: routes.asm.programs.activity(occurrence.cruiseId, activity.id, Object.fromEntries(search.entries())) }) : routes.asm.catalog.activities.edit(activity.id)}>Chỉnh sửa</ButtonLink>}
        {canWeatherReschedule && <Button tone="secondary" disabled={busy} onClick={openWeatherModal}>Dời lịch do thời tiết</Button>}
        {canManageLifecycle && lifecycle.map(item => <Button key={item} tone={item === 'cancel' ? 'danger' : 'secondary'} disabled={busy} onClick={() => openAction(item)}>{labels[item]}</Button>)}
        {deleteAction}
      </div>
      {deleteAction && <p>{deleteNote}</p>}
    </Panel>}
    {weatherOpen && occurrence && (
      <Modal
        title="Dời lịch hoạt động do thời tiết"
        description={occurrence.name}
        busy={busy}
        onClose={() => { if (!busy) setWeatherOpen(false) }}
        footer={
          <>
            <Button tone="secondary" disabled={busy} data-overlay-dismiss onClick={() => setWeatherOpen(false)}>Hủy</Button>
            <Button busy={busy} disabled={busy || !weatherLocation.trim() || !weatherReason.trim()} onClick={() => void submitWeatherReschedule()}>
              Dời lịch & báo khách
            </Button>
          </>
        }
      >
        <div style={{ display: 'grid', gap: '12px' }}>
          <Field htmlFor="weather-location" label="Địa điểm tổ chức mới *">
            <input id="weather-location" value={weatherLocation} disabled={busy} placeholder="VD: Phòng hội trường Boong 5" onChange={e => setWeatherLocation(e.target.value)} />
          </Field>
          <Field htmlFor="weather-meeting" label="Điểm tập trung mới (tùy chọn)">
            <input id="weather-meeting" value={weatherMeeting} disabled={busy} placeholder="VD: Sảnh chính Boong 5" onChange={e => setWeatherMeeting(e.target.value)} />
          </Field>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(12rem, 1fr))', gap: '12px' }}>
            <DateTime24Field id="weather-start" label="Giờ bắt đầu mới (tùy chọn)" value={weatherStart} disabled={busy} onChange={setWeatherStart} />
            <DateTime24Field id="weather-end" label="Giờ kết thúc mới (tùy chọn)" value={weatherEnd} disabled={busy} onChange={setWeatherEnd} />
          </div>
          <Field htmlFor="weather-reason" label="Lý do thời tiết *">
            <textarea id="weather-reason" rows={2} value={weatherReason} disabled={busy} placeholder="VD: Mưa lớn trên boong mở, chuyển vào không gian trong nhà." onChange={e => setWeatherReason(e.target.value)} />
          </Field>
          {error && <Notice title="Chưa dời lịch được" tone="error">{error}</Notice>}
        </div>
      </Modal>
    )}
    {action && allowed(action) && <Modal title={action === 'delete' ? deleteLabel : labels[action]} busy={busy} onClose={() => { if (!busy) setAction(null) }} protectChanges={false} footer={<>
      <Button tone="secondary" disabled={busy} onClick={() => setAction(null)}>Hủy</Button>
      {action === 'delete' && pendingRemoval ? (
        <Button tone="secondary" busy={reconcilingRemoval} onClick={() => void reconcilePendingActivityRemoval()}>
          Đối chiếu lại từ máy chủ
        </Button>
      ) : (
        <Button tone={action === 'delete' || action === 'cancel' ? 'danger' : 'primary'} busy={busy} disabled={!allowed(action) || (action === 'delete' && isCruiseActivity && typeof programAccess.cruiseRevision !== 'number')} onClick={() => void confirm()}>
          {action === 'delete' ? deleteLabel : labels[action]}
        </Button>
      )}
    </>}>
      <p>Xác nhận {(action === 'delete' ? deleteLabel : labels[action]).toLocaleLowerCase('vi')} cho <strong>{activity.name}</strong>?</p>
      {action === 'delete' && <p>{deleteNote}</p>}
      {error && <Notice title="Không thực hiện được" tone="error">{error}</Notice>}
      {action === 'delete' && affectedPackages.length > 0 && (
        <Notice title="Các gói dịch vụ đang sử dụng hoạt động này" tone="error">
          <ul style={{ margin: '4px 0 8px', paddingLeft: '18px' }}>
            {affectedPackages.map(pkg => (
              <li key={pkg.packageId}>
                <strong>{pkg.packageName}</strong> ({pkg.packageCode}) · Trạng thái: {pkg.status}
              </li>
            ))}
          </ul>
          {cruiseId && (
            <Button
              size="compact"
              tone="secondary"
              onClick={() => {
                setAction(null)
                navigate(`/asm/preparation/${encodeURIComponent(cruiseId)}/packages`)
              }}
            >
              Mở Gói và giá để điều chỉnh
            </Button>
          )}
        </Notice>
      )}
      {action === 'delete' && pendingRemoval && (
        <Notice title="Chưa xác nhận được kết quả gỡ hoạt động" tone="warning">
          <p>Kết nối bị gián đoạn trước khi máy chủ phản hồi. Vui lòng đối chiếu lại danh sách hoạt động từ máy chủ trước khi thực hiện tiếp.</p>
        </Notice>
      )}
    </Modal>}
  </>
}
