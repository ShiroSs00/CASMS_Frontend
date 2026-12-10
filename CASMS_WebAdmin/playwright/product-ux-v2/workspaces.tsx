// Actual workspace entry components; all API traffic is intercepted by the test runner.
import {createRoot} from 'react-dom/client'
import {createMemoryRouter,RouterProvider} from 'react-router'
import {setSessionAccess} from '../../src/shared/auth'
import {setApiAccessToken} from '../../src/shared/api'
import {AdminRoleContext} from '../../src/shared/ui/admin-shell/admin-account-context'
import {AsmPreparationInbox} from '../../src/features/cruises/components/AsmPreparationInbox'
import {CruisePlanQueuePage} from '../../src/features/cruises/pages/CruisePlanQueuePage'
import {FinanceInsuranceInboxPage} from '../../src/features/cruises/pages/FinanceInsuranceInboxPage'
import {FinanceBookingsPage} from '../../src/features/booking/pages/FinanceBookingsPage'
import {ShipOperationsWorkspace} from '../../src/features/cruises/staffing/ShipOperationsWorkspace'
import {EmployeesPage} from '../../src/features/employees/EmployeesPage'
import '../../src/styles/fonts.css'
import '../../src/styles/tokens.css'
import '../../src/styles/reset.css'
import '../../src/styles/global.css'
const key=new URLSearchParams(location.search).get('module')??'asm'
const screens={asm:{role:'ACTIVITY_SERVICE_MANAGER',path:'/asm/preparation',element:<AsmPreparationInbox/>},ops:{role:'OPERATIONS_MANAGER',path:'/operations/reviews',element:<CruisePlanQueuePage/>},insurance:{role:'FINANCE_OFFICER',path:'/finance/insurance',element:<FinanceInsuranceInboxPage/>},finance:{role:'FINANCE_OFFICER',path:'/finance/bookings',element:<FinanceBookingsPage/>},ship:{role:'SHIP_MANAGER',path:'/ship-management/staffing-reviews',element:<ShipOperationsWorkspace/>},hr:{role:'HR_MANAGER',path:'/hr/employees',element:<EmployeesPage/>},admin:{role:'ADMIN',path:'/admin/system',element:<EmployeesPage/>}}
const screen=screens[key as keyof typeof screens]??screens.asm
setSessionAccess({status:'ready',userId:'fixture-reviewer',roles:[screen.role],permissions:['CRUISE_READ','CRUISE_PREPARATION_CONFIRM','USER_READ','USER_CREATE','USER_UPDATE','USER_STATUS_CHANGE','BOOKING_READ','PAYMENT_READ','PAYMENT_REPORT','STAFFING_READ','STAFFING_REVIEW','PREPARATION_READ','SERVICE_READ','SUPPLIER_READ'],error:''})
setApiAccessToken('synthetic-local-only')
createRoot(document.getElementById('root')!).render(<AdminRoleContext.Provider value={[screen.role]}><RouterProvider router={createMemoryRouter([{path:'*',element:screen.element}],{initialEntries:[screen.path]})}/></AdminRoleContext.Provider>)
