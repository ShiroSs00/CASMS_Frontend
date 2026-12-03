import {useCallback} from 'react'
import {useReadQuery} from '@/shared/api'
import {useSessionAccess} from '@/shared/auth'
import {Button,ButtonLink,Empty,Notice,Panel} from '@/shared/ui'
import {cruisePackageApi} from './api'
import {QueryState} from './Workspace'
import {inclusionLabels} from './labels'

const registrationLabels:Record<string,string>={PENDING:'Đang chờ xác nhận',CONFIRMED:'Đã xác nhận đăng ký',COMPLETED:'Đã hoàn tất đăng ký',CANCELLED:'Đã hủy',REQUESTED:'Đã gửi yêu cầu',ACCEPTED:'Đã tiếp nhận',IN_PROGRESS:'Đang phục vụ',REJECTED:'Đã từ chối'}
export function CruisePackageEntitlements({bookingId,passengers,grantId}:{bookingId:string;passengers:{bookingPassengerId:string;fullName:string}[];grantId?:string}) {
  const access=useSessionAccess()
  const query=useReadQuery(`fare-entitlements:${bookingId}`,useCallback(async signal=>{
    const rows=await cruisePackageApi.entitlements(bookingId,signal)
    if(rows.some(row=>!passengers.some(p=>p.bookingPassengerId===row.bookingPassengerId)))throw new Error('Quyền lợi không khớp hành khách trong đặt chỗ.')
    return rows
  },[bookingId,passengers]))
  const rows=query.data?.filter(row=>!grantId||row.grantId===grantId)
  return <Panel title="Quyền lợi đi kèm">
    <QueryState loading={query.loading} error={query.error}/>
    {query.error&&<div><Button tone="secondary" size="compact" autoWidth onClick={query.retry}>Tải lại quyền lợi</Button></div>}
    {rows?.length===0&&<Empty title="Gói này không có quyền lợi dịch vụ đi kèm"/>}
    {rows&&rows.length>0&&<>
      <div style={{marginBottom:'12px'}}><Button tone="secondary" size="compact" autoWidth onClick={query.retry}>Cập nhật trạng thái</Button></div>
      {rows.map(row=><article key={row.grantId}><h3>{row.benefitName}</h3><p>{passengers.find(p=>p.bookingPassengerId===row.bookingPassengerId)?.fullName} · {row.sourcePackageName} · {inclusionLabels[row.inclusion]}</p>
        <p>{row.status==='ACTIVE'?'Còn hiệu lực':'Hết hiệu lực'}{row.grantedAt&&` · Cấp lúc ${new Date(row.grantedAt).toLocaleString('vi-VN')}`}</p>
        {row.usagePolicy==='UNLIMITED'?<p>Không giới hạn lượt · Đã dùng: {row.usedQuantity??0}.</p>:row.grantedQuantity!=null?<p>Được cấp: {row.grantedQuantity} · Đã dùng: {row.usedQuantity??0} · Còn lại: {row.remainingQuantity??0}.</p>:null}
        {row.usageStartsAt&&row.usageEndsAt&&<p>Hiệu lực: {new Date(row.usageStartsAt).toLocaleString('vi-VN')} – {new Date(row.usageEndsAt).toLocaleString('vi-VN')}.</p>}
        {row.registrations.length>0&&<ul>{row.registrations.map(r=><li key={r.operationId}>{r.operationType==='REGISTRATION'?'Đăng ký hoạt động/tour':'Yêu cầu dịch vụ'} · {registrationLabels[r.status]??'Đang xử lý'} · Số lượng: {r.quantity}{r.operationType==='SERVICE_REQUEST'&&access.inWorkScope('service-requests')&&access.canDo('SERVICE_REQUEST_READ')&&<ButtonLink tone="secondary" size="compact" to={`/customer-service/service-requests/${r.operationId}`}>Mở yêu cầu</ButtonLink>}</li>)}</ul>}
        {row.blockers.length>0&&<Notice title="Chưa thể sử dụng quyền lợi" tone="warning"><ul>{row.blockers.map((b,i)=><li key={`${b.code}:${i}`}>{b.message}</li>)}</ul></Notice>}
      </article>)}
    </>}
  </Panel>
}
