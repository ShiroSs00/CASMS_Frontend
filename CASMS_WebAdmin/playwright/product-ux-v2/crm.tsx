import { createRoot } from 'react-dom/client'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { CrmWorkforceWorkspace } from '../../src/features/cruises/components/CrmWorkforceWorkspace'
import { setSessionAccess } from '../../src/shared/auth'
import { setApiAccessToken } from '../../src/shared/api'
import { AdminShell } from '../../src/shared/ui/admin-shell'
import { AdminRoleContext } from '../../src/shared/ui/admin-shell/admin-account-context'
import '../../src/styles/fonts.css'
import '../../src/styles/tokens.css'
import '../../src/styles/reset.css'
import '../../src/styles/global.css'
setSessionAccess({status:'ready',userId:'fixture-crm',roles:['CRUISE_MANAGER'],permissions:['CRUISE_READ','CRUISE_PREPARATION_READ','CRUISE_PREPARATION_SUBMIT'],error:''})
setApiAccessToken('synthetic-crm-fixture-only')
const element=<AdminRoleContext.Provider value={['CRUISE_MANAGER']}><AdminShell><h1>Phối hợp chuyến · Dữ liệu giả lập</h1><CrmWorkforceWorkspace cruiseId="11111111-1111-4111-8111-111111111111" refreshKey="fixture" preparation={null} preparationSource="empty" canDispatch onReload={()=>{}} onBudget={()=>{}} /></AdminShell></AdminRoleContext.Provider>
createRoot(document.getElementById('root')!).render(<RouterProvider router={createMemoryRouter([{path:'*',element}],{initialEntries:['/cruise-management/cruises/11111111-1111-4111-8111-111111111111?section=staff']})}/> )
