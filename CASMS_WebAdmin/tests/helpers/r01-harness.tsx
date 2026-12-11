import { CrmAssignedManagers } from '../../src/features/cruises/components/CrmAssignedManagers'
import { createRoot } from 'react-dom/client'
import { createBrowserRouter, RouterProvider } from 'react-router'
import { useState } from 'react'
import { setSessionAccess } from '../../src/shared/auth/session-access'
import { setApiAccessToken } from '../../src/shared/api/client'
import { GroupControls } from '../../src/features/tour-groups/components/GroupControls'
import { GroupForm } from '../../src/features/tour-groups/components/GroupForm'
import { normalizeGroup } from '../../src/features/tour-groups/model/tour-group'
import '../../src/styles/fonts.css'
import '../../src/styles/tokens.css'
import '../../src/styles/reset.css'
import '../../src/styles/global.css'
const id='10000000-0000-4000-8000-000000000001'
const group=normalizeGroup({tourGroupId:id,shoreExcursionId:id,excursionName:'Tour bờ',groupCode:'TG-R01',maximumCapacity:10,assignedPassengers:0,availableCapacity:10,status:'PLANNED',supplierCoverageConfirmed:true,meetingPoint:'Cảng',assemblyTime:'2027-01-01T01:00:00Z',plannedDepartureTime:'2027-01-01T01:00:00Z',plannedReturnTime:'2027-01-01T03:00:00Z',supplierGuideReference:'Hướng dẫn viên nhà cung cấp A'})
const managersMode=new URLSearchParams(location.search).has('managers')
setSessionAccess({status:'ready',userId:'fixture-asm',roles:managersMode?['CRUISE_MANAGER']:['ACTIVITY_SERVICE_MANAGER'],permissions:['CRUISE_PREPARATION_SUBMIT','CRUISE_PREPARATION_READ','TOUR_GROUP_READ','TOUR_GROUP_STATUS_CHANGE','TOUR_GROUP_GUIDE_ASSIGN','TOUR_GROUP_UPDATE','EXCURSION_READ'],error:''})
setApiAccessToken('fixture-only')
function Harness(){const [saved,setSaved]=useState('');return <main className="admin">{managersMode?<CrmAssignedManagers cruiseId={id} managerOptions={{finance:[],ship:[],operations:[]}} confirmedManagers={{financeOfficerId:null,shipManagerId:null,operationsManagerId:null}} companyStaffOptions={[{userId:'10000000-0000-4000-8000-000000000002',fullName:'Nguyễn An',allowedRoles:['TOUR_COORDINATOR']}]} assignedCompanyStaff={[]} editable canEditManagers summaryVerified refreshing={false} onMutated={()=>setSaved('Đã đối chiếu')}/>:<><h1>Nhóm tour</h1><GroupControls group={group} onRefresh={()=>setSaved('Đã đọc kết quả')} hidePassengerActions/><GroupForm initial={group} busy={false} onSave={async body=>{setSaved(JSON.stringify(body))}}/></>}<output style={{overflowWrap:"anywhere"}}>{saved}</output></main>}
createRoot(document.getElementById('root')!).render(<RouterProvider router={createBrowserRouter([{path:'*',element:<Harness/>}])}/>)
