import { createRoot } from 'react-dom/client'
import { createMemoryRouter, RouterProvider, useLocation } from 'react-router'
import { authSession } from '../../src/features/auth/model/auth-session'
import { AdminGuard } from '../../src/features/auth/guards'
import { setSessionAccess } from '../../src/shared/auth'
import { AdminShell } from '../../src/shared/ui/admin-shell'
import { AdminRoleContext } from '../../src/shared/ui/admin-shell/admin-account-context'
import '../../src/styles/fonts.css'
import '../../src/styles/tokens.css'
import '../../src/styles/reset.css'
import '../../src/styles/global.css'
const params=new URLSearchParams(location.search)
const role=params.get('role')??'BOOKING_AGENT'
const user=await authSession.login('synthetic-fixture','synthetic-fixture')
setSessionAccess({status:'ready',userId:user.id,roles:[role],permissions:['SHIP_READ','SHIP_CREATE','SHIP_MODEL_READ','BOOKING_READ','CRUISE_READ','TOUR_PACKAGE_MANAGE','SERVICE_READ'],error:''})
function Destination(){const location=useLocation();return <AdminRoleContext.Provider value={[role]}><AdminShell><h1>Đích được phép · Fixture</h1><output aria-label="Đường dẫn hiện tại">{location.pathname+location.search}</output></AdminShell></AdminRoleContext.Provider>}
createRoot(document.getElementById('root')!).render(<RouterProvider router={createMemoryRouter([{element:<AdminGuard/>,children:[{path:'*',element:<Destination/>}]}],{initialEntries:[params.get('path')??'/booking-agent/bookings']})}/> )
