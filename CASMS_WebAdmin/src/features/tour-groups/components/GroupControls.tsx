import { useCallback, useRef, useState, type ReactNode } from 'react'
import { ApiError, useReadQuery } from '@/shared/api'
import { useSessionAccess } from '@/shared/auth'
import { workforceRoleLabel } from '@/shared/lib/workforce-roles'
import { Button, Field, Modal } from '@/shared/ui'
import { tourGroupApi } from '../api/tour-group-api'
import { checkPassengerAvailability, groupPassengerApi } from '../api/group-passenger-api'
import { useTourMutation } from '../hooks/useTourResource'
import { actionLabels, canPrepareGroup, coordinatorId, groupActions, isUuid, tourGroupConfirmGate, type GroupAction, type TourGroup } from '../model/tour-group'
import { TourError } from './TourUI'
import styles from './TourGroups.module.css'

const localizeRoleInCruise = (role?: string | null) => role ? workforceRoleLabel(role) : 'Nhân viên trên tàu'

type Control = GroupAction | 'assign-guide' | 'assign-passenger' | 'remove-passenger'
const labels: Record<Control, string> = { ...actionLabels, 'assign-guide':'Phân công điều phối viên', 'assign-passenger': 'Thêm hành khách', 'remove-passenger': 'Gỡ hành khách' }
const permission = (control: Control) => control==='assign-guide'?'TOUR_GROUP_GUIDE_ASSIGN': control === 'assign-passenger' ? 'TOUR_GROUP_PASSENGER_ASSIGN' : control === 'remove-passenger' ? 'TOUR_GROUP_PASSENGER_REMOVE' : 'TOUR_GROUP_STATUS_CHANGE'
export function GroupControls({
  group,
  onRefresh,
  hidePassengerActions = false,
  children,
}: {
  group: TourGroup
  onRefresh: () => void
  hidePassengerActions?: boolean
  children?: ReactNode
}) {
  const access = useSessionAccess()
  const mutation = useTourMutation()
  const pending=useRef<{control:Control;id:string}|null>(null)
  const blocked=mutation.busy||mutation.needsReview
  const [control, setControl] = useState<Control | null>(null), [idValue, setIdValue] = useState(''), [reason, setReason] = useState('')
  const loadOptions = useCallback(async (signal: AbortSignal) => control==='assign-guide'?(await tourGroupApi.coordinatorOptions(group.tourGroupId,signal)).map(v=>({id:v.id,label:`${v.name} · ${localizeRoleInCruise(v.roleInCruise)}`})): control === 'assign-passenger' ? (await groupPassengerApi.eligible(group.tourGroupId, signal)).map(row => ({ id: row.passengerId, label: row.fullName })) : control === 'remove-passenger' ? (await groupPassengerApi.list(group.tourGroupId, signal)).filter(row => row.assignmentStatus !== 'CANCELLED').map((row, index) => ({ id: row.passengerId, label: `Phân công ${index + 1} · ${row.passengerName??row.groupCode} · ${row.assignedAt ? new Date(row.assignedAt).toLocaleString('vi-VN') : 'Chưa có thời gian'}` })) : [], [control, group.tourGroupId])
  const options = useReadQuery(`group-control-options:${access.userId}:${group.tourGroupId}:${control}`, loadOptions)
  const preparing = canPrepareGroup(group.status)
  const needsId = control==='assign-guide'||control === 'assign-passenger' || control === 'remove-passenger'
  function open(next: Control) { if (blocked||!access.canDo(permission(next))) return; mutation.clearError(); setReason(''); setIdValue(''); setControl(next) }
  async function execute() {
    if (!control || !access.canDo(permission(control)) || (needsId && !options.data?.some(row => row.id === idValue)) || (control === 'cancel' && (!reason.trim() || reason.trim().length > 500))) return
    pending.current={control,id:idValue}
    const id = group.tourGroupId
    const result = await mutation.run<TourGroup>(async (signal) => {
      if(control==='assign-guide')return tourGroupApi.assignCoordinator(id,idValue,signal)
      if (control === 'assign-passenger') {
        const current = await tourGroupApi.get(id, signal)
        await checkPassengerAvailability(current, idValue.trim(), signal)
        return tourGroupApi.assignPassenger(id, idValue.trim(), signal)
      }
      if (control === 'remove-passenger') return tourGroupApi.removePassenger(id, idValue.trim(), signal)
      if (control === 'start') {
        const [fresh, roster] = await Promise.all([tourGroupApi.get(id, signal), groupPassengerApi.list(id, signal)])
        const activeRoster = roster.filter(row => row.assignmentStatus !== 'CANCELLED')
        if (fresh.status !== 'ASSEMBLING') throw new ApiError('Nhóm phải ở trạng thái đang tập trung trước khi khởi hành.', 0)
        if (activeRoster.length !== fresh.assignedPassengers) throw new ApiError('Chưa xác minh đầy đủ danh sách hành khách. Tải lại nhóm trước khi tiếp tục.', 0)
        if (!activeRoster.length) throw new ApiError('Nhóm chưa có hành khách được phân công.', 0)
        const plannedStart = fresh.plannedDepartureTime ? Date.parse(fresh.plannedDepartureTime) : Number.NaN
        if (!Number.isFinite(plannedStart) || Date.now() < plannedStart) {
          throw new ApiError('Chưa đến giờ khởi hành dự kiến của nhóm.', 0)
        }
        if (activeRoster.some(row => row.assignmentStatus === 'ASSIGNED')) {
          throw new ApiError('Vẫn còn hành khách chưa được điểm danh khởi hành.', 0)
        }
      }
      if (control === 'complete') {
        const [fresh, roster] = await Promise.all([tourGroupApi.get(id, signal), groupPassengerApi.list(id, signal)])
        const activeRoster = roster.filter(row => row.assignmentStatus !== 'CANCELLED')
        if (fresh.status !== 'DEPARTED') throw new ApiError('Nhóm phải đang trong trạng thái khởi hành trước khi xác nhận trở về.', 0)
        if (activeRoster.length !== fresh.assignedPassengers) throw new ApiError('Chưa xác minh đầy đủ danh sách hành khách. Tải lại nhóm trước khi tiếp tục.', 0)
        if (!activeRoster.length) throw new ApiError('Nhóm chưa có hành khách hợp lệ để xác nhận trở về.', 0)
        if (activeRoster.some(row => row.assignmentStatus !== 'COMPLETED')) {
          throw new ApiError('Vẫn còn hành khách chưa được xác nhận trở về.', 0)
        }
      }
      return tourGroupApi.transition(id, control, reason.trim(), signal)
    })
    if (!result.ok) return
    setControl(null)
    onRefresh()
  }
  async function review(){
    const operation=pending.current
    if(!operation)return
    const confirmed=await mutation.reconcile(async()=>{
      if(operation.control==='assign-passenger'||operation.control==='remove-passenger'){
        const roster=await groupPassengerApi.list(group.tourGroupId)
        const assigned=roster.some(row=>row.passengerId===operation.id&&row.assignmentStatus!=='CANCELLED')
        return operation.control==='assign-passenger'?assigned:!assigned
      }
      const fresh=await tourGroupApi.get(group.tourGroupId)
      if(operation.control==='assign-guide')return coordinatorId(fresh)===operation.id
      const states={confirm:'ASSEMBLING',start:'DEPARTED',complete:'RETURNED',cancel:'CANCELLED'}
      return fresh.status===states[operation.control]
    })
    if(confirmed){setControl(null);onRefresh()}
  }
  const confirmGate = tourGroupConfirmGate(group)
  return <div className={styles.detailActions} role="group" aria-label="Thao tác nhóm tour">
    {children}
    {mutation.needsReview&&<div role="status"><p>Chưa xác nhận được kết quả đã gửi. Đối chiếu trước khi thao tác tiếp.</p><Button tone="secondary" disabled={mutation.busy} onClick={()=>void review()}>Đối chiếu kết quả đã lưu</Button></div>}
    {preparing && confirmGate.status === 'UNVERIFIED' && <div role="status"><p>{confirmGate.message}</p><Button tone="secondary" disabled={blocked} onClick={onRefresh}>Tải lại dữ liệu</Button></div>}
    {preparing && <>
        {access.canDo('TOUR_GROUP_GUIDE_ASSIGN') && <Button tone="secondary" disabled={blocked} onClick={()=>open('assign-guide')}>Phân công điều phối viên</Button>}
        {!hidePassengerActions && access.canDo('TOUR_GROUP_PASSENGER_ASSIGN') && <Button tone="secondary" disabled={blocked || !access.canDo('TOUR_GROUP_PASSENGER_ASSIGN') || group.availableCapacity === 0} onClick={() => open('assign-passenger')}>{labels['assign-passenger']}</Button>}
        {!hidePassengerActions && access.canDo('TOUR_GROUP_PASSENGER_REMOVE') && <Button tone="secondary" disabled={blocked || !access.canDo('TOUR_GROUP_PASSENGER_REMOVE') || group.assignedPassengers === 0} onClick={() => open('remove-passenger')}>{labels['remove-passenger']}</Button>}
    </>}
    {groupActions(group.status).map(action => access.canDo(permission(action)) ? <Button key={action} tone={action === 'cancel' ? 'danger' : 'secondary'} disabled={blocked || (action === 'confirm' && !confirmGate.allowed)} title={action === 'confirm' && !confirmGate.allowed ? (confirmGate.message ?? undefined) : undefined} onClick={() => open(action)}>{labels[action]}</Button> : null)}
    {control && access.canDo(permission(control)) && <Modal title={labels[control]} busy={mutation.busy} onClose={() => setControl(null)} footer={<div className={styles.actions}><Button tone="secondary" disabled={mutation.busy} onClick={() => setControl(null)} data-overlay-dismiss>Quay lại</Button>{access.canDo(permission(control)) && <Button tone={control === 'cancel' || control === 'remove-passenger' ? 'danger' : 'primary'} disabled={blocked || !access.canDo(permission(control)) || (control === 'confirm' && !confirmGate.allowed) || (needsId && (options.loading || Boolean(options.error) || !isUuid(idValue.trim()))) || (control === 'cancel' && (!reason.trim() || reason.trim().length > 500))} onClick={() => void execute()}>{mutation.busy ? 'Đang xử lý…' : 'Xác nhận'}</Button>}</div>}>
      <p className={styles.text}>Nhóm {group.groupCode}</p>
      {needsId && <><Field htmlFor="tour-assignment-id" label={control === 'assign-guide' ? 'Nhân viên đang được phân công trên chuyến *' : control === 'assign-passenger' ? 'Hành khách đủ điều kiện *' : 'Phân công hành khách hiện tại *'}><select id="tour-assignment-id" disabled={blocked || options.loading || Boolean(options.error)} value={idValue} onChange={event => setIdValue(event.target.value)}><option value="">{control === 'assign-guide' ? 'Chọn điều phối viên' : 'Chọn hành khách'}</option>{options.data?.map(row => <option key={row.id} value={row.id}>{row.label}</option>)}</select></Field>{options.error && <TourError error={options.error} onRetry={options.retry} />}{!options.loading && options.data?.length === 0 && <p>{control === 'assign-guide' ? 'Chưa có nhân viên đang hoạt động trên chuyến phù hợp với lịch nhóm. Kiểm tra phân công nhân sự và giờ khởi hành, trở về.' : 'Không có hành khách phù hợp với nhóm này.'}</p>}</>}
      {control === 'remove-passenger' && <p>Xác nhận gỡ phân công đã chọn khỏi nhóm này.</p>}
      {control === 'cancel' && <><p>Hủy nhóm cũng hủy các phân công hành khách của nhóm.</p><Field htmlFor="tour-cancel-reason" label="Lý do hủy *"><textarea id="tour-cancel-reason" required maxLength={500} disabled={blocked} value={reason} onChange={(event) => setReason(event.target.value)} /></Field></>}
      {control === 'confirm' && <p>Nhà cung cấp phải hoàn tất xác nhận cung ứng tour trước khi xác nhận nhóm. Điều phối viên nội bộ hỗ trợ hành khách và không thay thế hướng dẫn viên.</p>}
      {control === 'start' && <p>Nhóm cần có hành khách được phân công và đã đến giờ khởi hành dự kiến. Hệ thống kiểm tra điều kiện trước khi cập nhật.</p>}
      {mutation.error != null && <TourError error={mutation.error} />}{mutation.needsReview&&<Button tone="secondary" disabled={mutation.busy} onClick={()=>void review()}>Đối chiếu kết quả đã lưu</Button>}

    </Modal>}
  </div>
}
