import React from 'react'
import { createRoot } from 'react-dom/client'
import { MemoryRouter } from 'react-router'
import { setSessionAccess } from '../src/shared/auth/session-access'
import { setApiAccessToken } from '../src/shared/api'
import { CrmWorkforceWorkspace } from '../src/features/cruises/components/CrmWorkforceWorkspace'
import '../src/styles/tokens.css'
import '../src/styles/reset.css'
import '../src/styles/global.css'
setApiAccessToken('isolated-fixture')
setSessionAccess({status:'ready',userId:'crm-r01',roles:['CRUISE_MANAGER'],permissions:['CRUISE_PREPARATION_SUBMIT','CRUISE_READ','SUPPLIER_READ','SHIP_READ'],error:''})
const preparation={scheduleRevision:7,request:null,services:[],hasOperatingBudget:true}
createRoot(document.getElementById('root')!).render(<MemoryRouter><main className="admin"><CrmWorkforceWorkspace cruiseId="11111111-1111-4111-8111-111111111111" refreshKey="r01" preparation={preparation} preparationSource="ready" canDispatch={true} onReload={()=>{}} onBudget={()=>{}} /></main></MemoryRouter>)
