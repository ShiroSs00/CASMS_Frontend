import { Navigate } from 'react-router'
import { useSessionAccess } from '@/shared/auth'
import { Button, ButtonLink, Notice, PageHeader } from '@/shared/ui'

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
  const booking = bookingCruiseView(access.roles)
  const serviceWorkspace = access.roles.includes('ACTIVITY_SERVICE_MANAGER') &&
    !access.roles.some(role => ['ADMIN', 'CRUISE_MANAGER', 'OPERATIONS_MANAGER'].includes(role)) &&
    access.has('TOUR_PACKAGE_MANAGE')
  const { query, state, ships, shipsError, retryShips, updateQuery, resetQuery, retry } = useCruiseList()
  return <CruiseFrame>
    <div className={`${styles.content} ${styles.crmList}`}>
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
      <div className={styles.listTable}><CruiseListContent state={state} query={query} onPage={(page) => updateQuery({ page })} onRetry={retry} bookingOnly={booking} /></div>
    </div>
  </CruiseFrame>
}
