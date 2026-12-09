import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router'
import { setSessionAccess } from '../../src/shared/auth'
import { setApiAccessToken } from '../../src/shared/api'
import { PreparationReviewSummary } from '../../src/features/cruises/components/PreparationReviewSummary'
import { ShipOperationsWorkspace } from '../../src/features/cruises/staffing/ShipOperationsWorkspace'
import type { PlanView } from '../../src/features/cruises/api/mainflow-api'
import type { StaffingRequest } from '../../src/features/cruises/staffing/staffing-api'
import '../../src/styles/fonts.css'
import '../../src/styles/tokens.css'
import '../../src/styles/reset.css'
import '../../src/styles/global.css'
const params = new URLSearchParams(location.search)
const scenario = params.get('scenario') ?? 'ready'
const role = params.get('role') ?? 'CRUISE_MANAGER'
setApiAccessToken('hf01-synthetic-fixture')
setSessionAccess({status:'ready',userId:'hf01-fixture',roles:[role],permissions:[...(scenario==='ops-detail'?[]:['CRUISE_READ']),'CRUISE_PREPARATION_READ','CRUISE_PREPARATION_SUBMIT','CRUISE_VALIDATE','CRUISE_STAFF_READ'],error:''})
const request: StaffingRequest = {id:'req',cruiseId:'cruise',cruiseCode:'HF01-FIXTURE',cruiseName:'Chuyến kiểm thử HF01',departure:'2030-01-01T00:00:00Z',returning:'2030-01-02T00:00:00Z',status:'SHIP_REVIEWED',workflowVersion:scenario === 'retired' ? 'V2' : 'V3',revision:3,requirements:[],needs:[],serviceNeeds:[],shipPlanStale:scenario==='stale'}
createRoot(document.getElementById('root')!).render(<BrowserRouter><main className="admin">
  {scenario==='ship' ? <ShipOperationsWorkspace/> : <PreparationReviewSummary audience={role==='OPERATIONS_MANAGER'?'ops':'crm'} cruiseId="cruise" refreshKey="fixture" staffingData={scenario==='ops-detail'?undefined:{request,services:[],scheduleRevision:3,hasOperatingBudget:true}} staffingState={scenario==='ops-detail'?undefined:'ready'} plan={scenario==='ops-detail'?{cruiseCode:'HF01-FIXTURE',planStatus:'DRAFT',revision:3,planBlockers:[],staffingApproval:{requestId:'req',revision:3}} as PlanView:undefined} workData={{shipAssigned:true,tasks:[{group:'ASM',status:'COMPLETED'}]}} workState="ready" planState="empty"/>}
</main></BrowserRouter>)
