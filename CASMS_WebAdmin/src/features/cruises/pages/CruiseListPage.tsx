import { Navigate, useLocation } from 'react-router'
import { useSessionAccess } from '@/shared/auth'
import { Button, ButtonLink, Field, Notice, PageHeader } from '@/shared/ui'

import { CruiseFilters, CruiseFrame, CruiseListContent } from '../components/CruiseUI'
import { useCruiseList } from '../hooks/useCruiseList'
import styles from '../components/Cruises.module.css'
import { bookingCruiseView } from '../model/cruise-visibility'

export function CruiseListPage() {
  const access = useSessionAccess()
  if (access.roles.includes('OPERATIONS_MANAGER') && !access.roles.some(role=>['ADMIN','CRUISE_MANAGER'].includes(role))) {
    return <Navigate replace to="/operations/reviews"/>
  }
  return <CruiseListContentPage/>
}

function CruiseListContentPage() {
  const access = useSessionAccess()
  const crm=useLocation().pathname.startsWith('/cruise-management/')
  const booking = bookingCruiseView(access.roles)
  const serviceWorkspace = access.roles.includes('ACTIVITY_SERVICE_MANAGER') &&
    !access.roles.some(role => ['ADMIN', 'CRUISE_MANAGER', 'OPERATIONS_MANAGER'].includes(role)) &&
    access.has('TOUR_PACKAGE_MANAGE')
  const { query, state, ships, shipsError, retryShips, updateQuery, resetQuery, retry } = useCruiseList()
  return <CruiseFrame>
    <div className={`${styles.content} ${crm?styles.crmList:''}`}>
      <PageHeader
        title={serviceWorkspace ? 'Chuẩn bị chuyến — Chuyến được phép cấu hình' : booking ? 'Chuyến đang nhận đặt chỗ' : 'Chuyến khởi hành'}
        actions={
          <>
            {serviceWorkspace && <ButtonLink tone="secondary" to="/asm/preparation">Yêu cầu chuẩn bị</ButtonLink>}
            {access.canDo('CRUISE_CREATE') && <ButtonLink to="/cruise-management/cruises/new">Tạo chuyến khởi hành</ButtonLink>}
          </>
        }
      />
      {(query.sourceTripId||query.sourceVersionId)&&<Notice title="Chuyến dùng lịch trình đã chọn"><Button tone="text" onClick={()=>updateQuery({sourceTripId:'',sourceVersionId:''})}>Bỏ lọc theo lịch trình</Button></Notice>}
      <CruiseFilters query={query} ships={ships} onChange={updateQuery} onReset={resetQuery} bookingOnly={booking} />
      {shipsError && <Notice title="Chưa tải được bộ lọc tàu" tone="warning"><p>{shipsError}</p><Button tone="secondary" onClick={retryShips}>Tải lại danh sách tàu</Button></Notice>}
      {crm&&<div className={styles.crmResultsToolbar}><h2>Danh sách chuyến{state.status==='ready'?` · ${state.data.total}`:''}</h2><Field htmlFor="crm-page-size" label="Số dòng mỗi trang"><select id="crm-page-size" value={query.pageSize} onChange={event=>updateQuery({pageSize:Number(event.target.value),page:1})}>{[12,24,48].map(size=><option key={size} value={size}>{size} dòng</option>)}{![12,24,48].includes(query.pageSize)&&<option value={query.pageSize}>{query.pageSize} dòng</option>}</select></Field></div>}
      <div className={styles.listTable}><CruiseListContent state={state} query={query} onPage={(page) => updateQuery({ page })} onRetry={retry} bookingOnly={booking} /></div>
    </div>
  </CruiseFrame>
}
