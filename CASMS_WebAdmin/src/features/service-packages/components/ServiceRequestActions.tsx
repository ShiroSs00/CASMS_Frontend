import {mutationOutcomeUnknown} from '@/shared/lib/mutation-outcome'
import { useCallback,useRef, useState } from 'react'
import {apiRequest, useReadQuery} from '@/shared/api'
import {OperationalCruisePackageEntitlement} from '@/domain/cruise-package'
import { useSessionAccess } from '@/shared/auth'
import { Button, ButtonLink, Field,Modal, Notice, Panel } from '@/shared/ui'
import { servicePackageApi } from '../api/service-package-api'
import { catalogTime, formatUnitCode, type ServiceRequest } from '../model/catalog'

const labels = { assign: 'Phân công nhân viên', accept: 'Tiếp nhận yêu cầu', reject: 'Từ chối yêu cầu', start: 'Bắt đầu thực hiện', complete: 'Hoàn thành yêu cầu', cancel: 'Hủy yêu cầu' }
type Action = keyof typeof labels
type AssigneeOption = { userId: string; username: string; fullName: string | null }
export function ServiceRequestActions({ request, onChanged }: { request: ServiceRequest; onChanged: () => void }) {
  const access = useSessionAccess()
  const [action, setAction] = useState<Action | null>(null), [busy, setBusy] = useState(false), [error, setError] = useState('')
  const [assigneeId, setAssigneeId] = useState(request.assignedUserId ?? '')
  const lock = useRef(false)
  const before = useRef<{request:ServiceRequest;action:Action;fulfillment?:{fulfilledQuantity:number;unitCode:string};assignedUserId?:string} | null>(null)
  const [fulfilledQuantity,setFulfilledQuantity]=useState(''),[needsReview,setNeedsReview]=useState(false)
  const [recoveryNotice,setRecoveryNotice]=useState('')
  const entitlement=useReadQuery(`service-request-entitlement:${access.userId}:${request.id}:${request.status}:${request.fulfilledQuantity??''}`,useCallback(signal=>request.fareBenefitSnapshotId?servicePackageApi.requestEntitlement(request.id,signal):Promise.resolve(null),[request.id,request.fareBenefitSnapshotId]))
  const ownAssignment = request.assignedUserId === access.userId
  const isManager = access.roles.includes('ADMIN') || access.roles.includes('OPERATIONS_MANAGER')
  const onboard = access.roles.includes('ONBOARD_STAFF') && !isManager
  const canLoadAssignees = action === 'assign' && Boolean(request.bookingId) && isManager && access.canDo('SERVICE_REQUEST_ASSIGN')
  const assignees = useReadQuery(
    `service-request-assignees:${access.userId}:${request.bookingId ?? ''}:${canLoadAssignees}`,
    useCallback(async signal => {
      if (!canLoadAssignees || !request.bookingId) return [] as AssigneeOption[]
      const booking = await apiRequest<{ cruiseId?: string }>(`/bookings/${encodeURIComponent(request.bookingId)}`, { signal })
      if (!booking?.cruiseId) return [] as AssigneeOption[]
      const staff = await apiRequest<unknown>(`/cruise/${encodeURIComponent(booking.cruiseId)}/staff`, { signal })
      if (!Array.isArray(staff)) return [] as AssigneeOption[]
      const seen = new Set<string>()
      const options: AssigneeOption[] = []
      for (const raw of staff) {
        if (!raw || typeof raw !== 'object') continue
        const r = raw as Record<string, unknown>
        if (r.status !== 'ACTIVE' || r.roleInCruise !== 'ONBOARD_STAFF' || typeof r.userId !== 'string' || typeof r.username !== 'string') continue
        if (seen.has(r.userId)) continue
        seen.add(r.userId)
        options.push({ userId: r.userId, username: r.username, fullName: typeof r.fullName === 'string' && r.fullName.trim() ? r.fullName.trim() : null })
      }
      return options
    }, [canLoadAssignees, request.bookingId]),
  )
  const snapshotUnit = request.fulfillmentUnitCode || request.unitCode || ''
  const actions: Action[] = request.status === 'REQUESTED'
    ? ['assign', 'accept', 'reject', 'cancel']
    : request.status === 'ACCEPTED'
      ? ['assign', ...(ownAssignment ? ['start' as const] : []), 'cancel']
      : request.status === 'IN_PROGRESS' && ownAssignment
        ? ['complete']
        : []
  const allowed = (action: Action) => {
    if (request.status === 'NO_SHOW') return false
    if (onboard && (!ownAssignment || action === 'assign' || action === 'cancel')) return false
    if (action === 'assign') return isManager && access.canDo('SERVICE_REQUEST_ASSIGN')
    if (action === 'cancel') return access.canDo('SERVICE_REQUEST_CREATE')
    if ((action === 'accept' || action === 'reject') && !ownAssignment && !isManager && !access.roles.includes('ACTIVITY_SERVICE_MANAGER')) return false
    return access.canDo('SERVICE_REQUEST_EXECUTE')
  }
  async function confirm() {
    if (!action || !actions.includes(action) || !allowed(action) || lock.current||needsReview) return
    let payload: {fulfilledQuantity?:number;unitCode?:string;assignedUserId?:string}|undefined
    let fulfillment: {fulfilledQuantity:number;unitCode:string}|undefined
    if (action === 'assign') {
      if (!assigneeId.trim()) { setError('Vui lòng chọn nhân viên trên tàu đủ điều kiện trước khi xác nhận phân công.'); return }
      payload = { assignedUserId: assigneeId.trim() }
    }
    if(action==='complete'&&request.fareBenefitSnapshotId) {
      if(entitlement.loading||entitlement.error||!entitlement.data||entitlement.data.grantId!==request.fareBenefitSnapshotId||entitlement.data.bookingPassengerId!==request.bookingPassengerId){setError('Cần đối chiếu quyền lợi của đúng yêu cầu trước khi hoàn tất.');return}
      const actual=Number(fulfilledQuantity)
      if(!fulfilledQuantity||!Number.isSafeInteger(actual)||actual!==request.quantity||!snapshotUnit){setError('Xác nhận đã phục vụ đủ toàn bộ số lượng yêu cầu theo đúng đơn vị trong snapshot đã mua.');return}
      fulfillment={fulfilledQuantity:actual,unitCode:snapshotUnit}
      payload = fulfillment
    }
    before.current = {request,action,fulfillment,assignedUserId:payload?.assignedUserId}
    lock.current = true; setBusy(true); setError('')
    let actionSaved=false
    try {
      await servicePackageApi.requestAction(request.id, action, payload)
      actionSaved=true
      if(fulfillment){
        const saved=await servicePackageApi.request(request.id)
        if(saved.status!=='COMPLETED'||saved.fulfilledQuantity!==fulfillment.fulfilledQuantity||saved.fulfillmentUnitCode!==fulfillment.unitCode)
          throw new Error('Chưa đối chiếu được số lượng và đơn vị đã ghi nhận.')
      }
      setAction(null);onChanged();entitlement.retry()
    }
    catch (reason) { setNeedsReview(actionSaved||mutationOutcomeUnknown(reason));setError(reason instanceof Error ? reason.message : 'Chưa cập nhật được yêu cầu.') }
    finally { lock.current = false; setBusy(false) }
  }
  async function reconcile(){
    if(lock.current)return
    lock.current=true;setBusy(true)
    try{
      const fresh=await servicePackageApi.request(request.id)
      if(fresh.id!==request.id)throw new Error('Phản hồi không đúng yêu cầu.')
      const operation=before.current
      const expected={accept:'ACCEPTED',reject:'REJECTED',start:'IN_PROGRESS',complete:'COMPLETED',cancel:'CANCELLED'}
      const confirmed=operation&&(operation.action==='assign'?fresh.assignedUserId===operation.assignedUserId:fresh.status===expected[operation.action])&&(!operation.fulfillment||fresh.fulfilledQuantity===operation.fulfillment.fulfilledQuantity&&fresh.fulfillmentUnitCode===operation.fulfillment.unitCode)
      if(!confirmed){
        if(operation && fresh.status===operation.request.status && fresh.assignedUserId===operation.request.assignedUserId && fresh.fulfilledQuantity===operation.request.fulfilledQuantity){
          setNeedsReview(false);setAction(null);setError('');setRecoveryNotice('Đã kiểm tra dữ liệu mới nhất: yêu cầu chưa đổi trạng thái. Bạn có thể kiểm tra lại nội dung và chủ động thực hiện tiếp.');onChanged();return
        }
        setError('Yêu cầu đã thay đổi. Tải lại nội dung và đối chiếu kết quả trước khi tiếp tục.');return
      }
      setNeedsReview(false);setAction(null);setError('');onChanged();entitlement.retry()
    }catch(reason){setError(reason instanceof Error?reason.message:'Chưa đối chiếu được yêu cầu.')}
    finally{lock.current=false;setBusy(false)}
  }
  if (!access.canDo('SERVICE_REQUEST_CREATE') && !access.canDo('SERVICE_REQUEST_ASSIGN') && !access.canDo('SERVICE_REQUEST_EXECUTE')) return null
  return <Panel title="Tiếp nhận và thực hiện">
    {recoveryNotice&&<Notice title="Đã kiểm tra lại yêu cầu" tone="info">{recoveryNotice}</Notice>}
    {request.status === 'NO_SHOW' && <Notice title="Khách không đến · Đã tính quyền lợi" tone="warning">
      Yêu cầu này đã được ghi nhận khách không đến{request.noShowAt ? ` lúc ${catalogTime(request.noShowAt)}` : ''}. Quyền lợi đã được tính sử dụng theo chính sách; không hoàn quyền lợi và không thể tiếp nhận, hủy hay hoàn tất lại.
    </Notice>}
    {entitlement.loading&&request.fareBenefitSnapshotId&&<p role="status">Đang đối chiếu quyền lợi…</p>}
    {entitlement.error&&<Notice title="Chưa đối chiếu được quyền lợi" tone="error"><p>{entitlement.error.message}</p><Button onClick={entitlement.retry}>Tải lại quyền lợi</Button></Notice>}
    {entitlement.data&&<OperationalCruisePackageEntitlement entitlement={entitlement.data}/>}
    {request.fareBenefitSnapshotId&&<p>Đã ghi nhận phục vụ: {request.fulfilledQuantity??'Chưa xác định'} {formatUnitCode(snapshotUnit) || 'Chưa có đơn vị nguồn'}. Giá tham chiếu danh mục: {request.unitPriceSnapshot != null ? `${request.unitPriceSnapshot.toLocaleString('vi-VN')} ${request.currencySnapshot ?? ''}`.trim() : 'Chưa xác định'}.</p>}
    {needsReview&&<Notice title="Chưa xác nhận được kết quả" tone="warning"><p>{error}</p><Button disabled={busy} onClick={()=>void reconcile()}>Kiểm tra lại trạng thái vừa gửi</Button></Notice>}
    {!onboard && !needsReview && request.status === 'REQUESTED' && (access.canDo('SERVICE_REQUEST_CREATE') || (access.canDo('SERVICE_REQUEST_EXECUTE') && (ownAssignment || isManager || access.roles.includes('ACTIVITY_SERVICE_MANAGER')))) && <ButtonLink tone="secondary" to={`/onboard-staff/service-requests/${request.id}/edit`}>Sửa số lượng và ghi chú</ButtonLink>}
    {actions.filter(allowed).map(act => <Button key={act} tone={act === 'cancel' || act === 'reject' ? 'danger' : onboard ? 'primary' : 'secondary'} disabled={busy || needsReview || !allowed(act)} onClick={() => { setAction(act); setError(''); setRecoveryNotice(''); if (act === 'assign') setAssigneeId(request.assignedUserId ?? '') }}>{labels[act]}</Button>)}
    {!ownAssignment && ['ACCEPTED', 'IN_PROGRESS'].includes(request.status) && <p>Chỉ nhân viên trên tàu được phân công mới có thể bắt đầu hoặc hoàn thành yêu cầu trong khung giờ đã đặt.</p>}
    {action && allowed(action) && <Modal title={labels[action]} busy={busy} onClose={() => setAction(null)} footer={<>
      <Button tone="secondary" data-overlay-dismiss disabled={busy} onClick={() => setAction(null)}>Quay lại</Button>
      <Button tone={action === 'cancel' || action === 'reject' ? 'danger' : 'primary'} busy={busy} disabled={busy || needsReview || !allowed(action) || (action === 'assign' && !assigneeId.trim())} onClick={() => void confirm()}>{labels[action]}</Button>
    </>}>
      {action === 'assign' ? <>
        <p>Chọn nhân viên trên tàu (ONBOARD_STAFF) đang hoạt động trên chuyến này để phụ trách yêu cầu.</p>
        {assignees.loading && <p role="status">Đang tải danh sách nhân viên trên tàu…</p>}
        {assignees.error && <Notice tone="error" title="Chưa tải được nhân viên của chuyến"><Button tone="secondary" onClick={assignees.retry}>Tải lại nhân viên</Button></Notice>}
        <Field htmlFor="service-request-assignee" label="Nhân viên trên tàu phụ trách *">
          <select id="service-request-assignee" value={assigneeId} disabled={busy || assignees.loading} onChange={e => { setAssigneeId(e.target.value); setError('') }}>
            <option value="">-- Chọn nhân viên trên tàu --</option>
            {(assignees.data ?? []).map(staff => (
              <option key={staff.userId} value={staff.userId}>
                {staff.fullName ? `${staff.fullName} (${staff.username})` : staff.username}
              </option>
            ))}
          </select>
        </Field>
      </> : <p>Xác nhận {labels[action].toLocaleLowerCase('vi')} cho yêu cầu đang xem?</p>}
      {action==='complete'&&request.fareBenefitSnapshotId&&<><Field htmlFor="service-actual-fulfilled" label={`Số lượng đã phục vụ thực tế (${formatUnitCode(snapshotUnit) || 'chưa có đơn vị'}) *`}><input id="service-actual-fulfilled" type="number" min={request.quantity} max={request.quantity} step="1" required value={fulfilledQuantity} onChange={e=>setFulfilledQuantity(e.target.value)}/></Field><p>Chỉ xác nhận hoàn tất khi đã phục vụ đủ toàn bộ số lượng yêu cầu theo đơn vị snapshot đã mua.</p></>}
      {error && <Notice tone="error" title="Không thực hiện được">{error}</Notice>}</Modal>}
  </Panel>
}
