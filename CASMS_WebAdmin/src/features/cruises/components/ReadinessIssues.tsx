import {uniqueOperationsIssues} from '../model/operations-issues'
import {useSessionAccess} from '@/shared/auth'
import {canRoleOpenAdminPath} from '@/shared/ui/admin-shell'
import {Badge,ButtonLink,DataTable} from '@/shared/ui'
import type {ReadinessIssueDto} from '../api/dto'
import {readinessTarget} from '../model/readiness-target'
import {validCruiseContextId} from '@/shared/lib/cruise-context'
import {businessCopy,domainStatus} from '@/shared/i18n/business-copy'
import {opsChargeCatalogTarget} from '../model/ops-v3-review'
import {readinessAction,readinessMessage} from '../model/readiness-copy'

export function ReadinessIssues({items,cruiseId,shipId,v3=false}:{items:ReadinessIssueDto[]|null|undefined;cruiseId:string;shipId:string|null;v3?:boolean}) {
  const access=useSessionAccess()
  if(!items?.length)return null
  const ordered=uniqueOperationsIssues(items,'readiness').sort((a,b)=>(a.severity==='BLOCKER'?0:a.severity==='WARNING'?1:2)-(b.severity==='BLOCKER'?0:b.severity==='WARNING'?1:2))
  return <DataTable label={businessCopy('cruise.readiness.details')} headers={['Điều kiện cần xử lý','Mức độ / Phạm vi','Bộ phận phụ trách','Xử lý']}>{ordered.map((item,index)=>{
    const saleTerms = ['SALE_TAX_APPROVAL_REQUIRED','SALE_PORT_FEE_APPROVAL_REQUIRED'].includes(item.code ?? '')
    const catalog = v3 && access.roles.includes('OPERATIONS_MANAGER') && access.has('PORT_READ') ? opsChargeCatalogTarget(item.code) : null
    const target=saleTerms && item.targetId === cruiseId
      ? `/operations/reviews/${encodeURIComponent(cruiseId)}?section=overview&step=review&focus=sale-terms`
      : readinessTarget(item,cruiseId,shipId)
    const url=target?new URL(target,'https://ocvviet.local'):null
    const allowed=Boolean((!v3||!item.ownerRole||item.ownerRole==='OPERATIONS_MANAGER')&&url&&item.requiredPermission&&(saleTerms ? access.roles.includes('OPERATIONS_MANAGER') && access.has('CRUISE_PRICING_APPROVE') : access.canDo(item.requiredPermission))&&canRoleOpenAdminPath(access.roles,url.pathname,url.search,access))
    const isOtherRoleOwner = item.ownerRole && !access.roles.includes(item.ownerRole)
    const ownerName = domainStatus('cruise.readiness.owner', item.ownerRole ?? 'UNKNOWN')
    const unavailable = isOtherRoleOwner
      ? `Hạng mục này do bộ phận ${ownerName} phụ trách hoàn tất trước khi mở bán.`
      : businessCopy(!validCruiseContextId(item.targetId)||!target?'cruise.readiness.targetUnavailable':'cruise.readiness.permissionUnavailable')
    const message=saleTerms ? item.code==='SALE_TAX_APPROVAL_REQUIRED' ? 'Thuế trong hồ sơ chưa được phê duyệt' : 'Phí cảng trong hồ sơ chưa được phê duyệt' : readinessMessage(item.code,item.message)
    const action=readinessAction(item.code)
    return <tr key={item.code+':'+item.targetId+':'+index}>
      <th scope="row">{message}{action&&<small>{action}</small>}
      <details><summary>{businessCopy('cruise.readiness.technical')}</summary><code>{item.code}</code>{item.allowedAction&&<p>{item.allowedAction}</p>}{item.evidence&&<pre>{item.evidence}</pre>}</details>
      </th><td><Badge label={domainStatus('cruise.readiness',item.severity??'UNKNOWN')} tone={item.severity==='BLOCKER'?'error':'warning'}/><small>{domainStatus('cruise.readiness.scope',item.scope??'UNKNOWN')}</small></td>
      <td>{ownerName}</td>
      <td>{catalog?<ButtonLink tone="secondary" size="compact" autoWidth to={catalog}>Đối chiếu danh mục</ButtonLink>:allowed&&target?<ButtonLink size="compact" autoWidth tone="secondary" to={target+(target.includes('?')?'&':'?')+new URLSearchParams({cruiseId,targetType:item.targetType??'',targetId:item.targetId??'',returnTo:'/cruise-management/cruises/'+cruiseId+'?section=checks'})}>{saleTerms?'Xem hồ sơ và thuế/phí':businessCopy('cruise.readiness.resolve')}</ButtonLink>:<p>{unavailable}</p>}</td>
    </tr>
  })}</DataTable>
}
