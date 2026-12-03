// Synthetic component fixture only: requests are intercepted by the test suite.
import { createRoot } from 'react-dom/client'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { setSessionAccess } from '../../src/shared/auth'
import { setApiAccessToken } from '../../src/shared/api'
import { FixedServiceReservations } from '../../src/domain/service-reservations'
import { UnsavedForms } from '../../src/shared/ui'
import '../../src/styles/tokens.css'
import '../../src/styles/fonts.css'
import '../../src/styles/reset.css'
import '../../src/styles/global.css'
const params = new URLSearchParams(location.search)
const role=params.get('role') ?? 'OPERATIONS_MANAGER'
setApiAccessToken('synthetic-test-token')
setSessionAccess({status:'ready',userId:'ops-fixture',roles:[role],permissions:['CRUISE_READ',...(params.has('readonly')?[]:['CRUISE_VALIDATE'])],error:''})
const element=<UnsavedForms><main style={{padding:'var(--space-4)',background:'var(--bg)',color:'var(--fg)',minHeight:'100vh'}}><h1>Chuyến thử nghiệm · Tàu OceVie</h1><p>Dữ liệu mô phỏng để kiểm tra giao diện.</p><FixedServiceReservations cruiseId="cruise-test" cruiseStatus={params.get('status')??'PUBLISHED'}/></main></UnsavedForms>
createRoot(document.getElementById('root')!).render(<RouterProvider router={createMemoryRouter([{path:'*',element}])}/> )
