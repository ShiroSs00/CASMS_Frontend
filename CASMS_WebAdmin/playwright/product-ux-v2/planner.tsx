// In-memory authorized fixture. No HTTP or production persistence.
import { useRef } from 'react'
import { createRoot } from 'react-dom/client'
import { createMemoryRouter, RouterProvider, Outlet, useParams } from 'react-router'
import { createPreviewGateway } from '../../src/features/trip-planning/api/preview'
import { Context } from '../../src/features/trip-planning/planning-context'
import { PlanningFault, type PlanningGateway } from '../../src/features/trip-planning/api/gateway'
import { TripInfoPage } from '../../src/features/trip-planning/pages/TripInfoPage'
import { TripListPage } from '../../src/features/trip-planning/pages/TripListPage'
import { TripSchedulePage } from '../../src/features/trip-planning/pages/TripSchedulePage'
import { setSessionAccess } from '../../src/shared/auth'
import { AdminShell } from '../../src/shared/ui/admin-shell'
import { AdminRoleContext } from '../../src/shared/ui/admin-shell/admin-account-context'
import '../../src/styles/fonts.css'
import '../../src/styles/tokens.css'
import '../../src/styles/reset.css'
import '../../src/styles/global.css'
import styles from '../../src/features/trip-planning/Planning.module.css'
const base=createPreviewGateway('normal'),id='11111111-1111-4111-8111-111111111111'
let trip=await base.getTrip(id)
let version=await base.version(trip.versions![0].versionId)
trip={...trip,name:'Hải trình kiểm chứng Planner',durationDays:5,durationNights:4,info:{...trip.info,name:'Hải trình kiểm chứng Planner',earliestDeparture:'08:00',latestDeparture:'20:00'}}
version={...version,days:Array.from({length:5},(_,i)=>({...version.days[0],key:`fixture-day-${i}`,dayNumber:i+1,title:`Ngày ${i+1}`,dayType:'SEA_DAY' as const,plannedDepartureTime:i===0?'08:00:30.5':null}))}
const gateway:PlanningGateway={...base,
 list:async()=>({content:[structuredClone(trip)],totalPages:1,totalElements:1}),getTrip:async()=>structuredClone(trip),version:async()=>structuredClone(version),
 saveInfo:async info=>{sessionStorage.setItem('fixture:info-payload',JSON.stringify(info));trip={...trip,name:info.name,info:structuredClone(info)};return structuredClone(trip)},
 save:async(_current,content)=>{
  if(sessionStorage.getItem('fixture:reject-save')==='1'){sessionStorage.removeItem('fixture:reject-save');throw new PlanningFault('Lỗi lưu giả lập; dữ liệu đang nhập được giữ.',422,'FIXTURE_REJECTED')}
  sessionStorage.setItem('fixture:planner-payload',JSON.stringify(content));version={...version,...structuredClone(content),revision:version.revision+1};return structuredClone(version)
 }
}
const permissions=['TRIP_READ','TRIP_CREATE','TRIP_UPDATE','TRIP_PLAN_WRITE','TRIP_PLAN_READ']
setSessionAccess({status:'ready',userId:'preview-editor',roles:['CRUISE_MANAGER'],permissions,error:''})
function Frame(){const unsavedRef=useRef(false);return <AdminRoleContext.Provider value={['CRUISE_MANAGER']}><AdminShell><div className={styles.workspace}><p>Dữ liệu giả lập · Không kết nối hệ thống thật</p><Context.Provider value={{gateway,root:'/cruise-management/trips',actorId:'preview-editor',can:p=>permissions.includes(p),unsavedRef}}><Outlet/></Context.Provider></div></AdminShell></AdminRoleContext.Provider>}
function Schedule(){const {id=''}=useParams();return <TripSchedulePage id={id}/>}
const path=new URLSearchParams(location.search).get('view')==='info'?'/cruise-management/trips/new':new URLSearchParams(location.search).get('view')==='list'?'/cruise-management/trips':`/cruise-management/trips/${id}/schedule`
createRoot(document.getElementById('root')!).render(<RouterProvider router={createMemoryRouter([{element:<Frame/>,children:[{path:'/cruise-management/trips',element:<TripListPage/>},{path:'/cruise-management/trips/new',element:<TripInfoPage/>},{path:'/cruise-management/trips/:id/schedule',element:<Schedule/>},{path:'/cruise-management/trips/:id/info',element:<TripInfoPage id={id}/>}]}],{initialEntries:[path]})}/> )
