import {createRoot} from 'react-dom/client'
import {createMemoryRouter,RouterProvider,useLocation} from 'react-router'
import {setSessionAccess} from '../../src/shared/auth'
import {setApiAccessToken} from '../../src/shared/api'
import {AdminRoleContext} from '../../src/shared/ui/admin-shell/admin-account-context'
import {AdminShell} from '../../src/shared/ui/admin-shell'
import {CrmCruiseWorkspace} from '../../src/features/cruises/components/CrmCruiseWorkspace'
import {AsmCruiseWorkspace} from '../../src/features/cruises/components/AsmCruiseWorkspace'
import {CruiseFormPage} from '../../src/features/cruises/pages/CruiseFormPage'
import type {CruiseDetailView} from '../../src/features/cruises/model/cruise-view'
import '../../src/styles/fonts.css'
import '../../src/styles/tokens.css'
import '../../src/styles/reset.css'
import '../../src/styles/global.css'
const asm=new URLSearchParams(location.search).has('asm'),role=asm?'ACTIVITY_SERVICE_MANAGER':'CRUISE_MANAGER',id='11111111-1111-4111-8111-111111111111'
setSessionAccess({status:'ready',userId:'fixture-decisions',roles:[role],permissions:['CRUISE_READ','CRUISE_CREATE','CRUISE_ASSIGN_SHIP','CRUISE_PREPARATION_READ','CRUISE_PREPARATION_SUBMIT','SHIP_READ','PORT_READ','TRIP_READ','TOUR_PACKAGE_MANAGE','ACTIVITY_READ','SERVICE_READ','EXCURSION_READ','SUPPLIER_READ'],error:''})
setApiAccessToken('synthetic-local-only')
const cruise={cruiseId:id,cruiseName:'Chuyến kiểm chứng quyết định',cruiseCode:'FIXTURE-DECISION',shipId:null,cruiseType:'MULTI_DAYS' as const,departureDatetime:'2031-06-01T01:00:00Z',returnDatetime:'2031-06-03T01:00:00Z',departurePortId:'port',returnPortId:'port',status:'DRAFT' as const,createdAt:'2031-01-01T00:00:00Z',updatedAt:'2031-01-01T00:00:00Z'}
const detail: CruiseDetailView={cruise,ship:null,departurePort:{portId:'port',portName:'Cảng fixture'},returnPort:{portId:'port',portName:'Cảng fixture'},itinerary:null,capacity:{shipTotalCapacity:null,activePassengerCount:null,remainingPassengerHeadroom:null},readiness:{state:'UNKNOWN',checks:[]},regulations:[],issues:[],bookingHasData:null,assignmentCapabilities:{assign:{allowed:false,reason:'Fixture chỉ đọc'},change:{allowed:false,reason:'Fixture chỉ đọc'},unassign:{allowed:false,reason:'Fixture chỉ đọc'}}}
function AsmRoute(){const path=useLocation().pathname;const tab=path.endsWith('/program')?'program':path.endsWith('/packages')?'packages':'overview';return <AdminShell><p>Dữ liệu giả lập · Các nguồn nghiệp vụ đang lỗi đọc</p><AsmCruiseWorkspace detail={detail} routeTab={tab} checkEpoch={0} onReload={()=>{}}/></AdminShell>}
const departure=new URLSearchParams(location.search).has('departure')
const element=departure?<CruiseFormPage/>:asm?<AsmRoute/>:<CrmCruiseWorkspace/>
createRoot(document.getElementById('root')!).render(<AdminRoleContext.Provider value={[role]}><RouterProvider router={createMemoryRouter([{path:'*',element},{path:'/cruise-management/cruises/new',element},{path:'/cruise-management/cruises/:cruiseId',element:departure?<CrmCruiseWorkspace/>:element}],{initialEntries:[departure?'/cruise-management/cruises/new':asm?`/asm/preparation/${id}?returnTo=%2Fasm%2Fpreparation`:`/cruise-management/cruises/${id}?from=fixture&section=overview`]})}/></AdminRoleContext.Provider>)
