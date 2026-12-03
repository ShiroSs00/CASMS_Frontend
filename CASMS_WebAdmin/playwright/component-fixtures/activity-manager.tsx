// Isolated component regression fixture. All data is synthetic; no live backend writes.
import React from 'react'
import {createRoot} from 'react-dom/client'
import {createMemoryRouter,RouterProvider} from 'react-router'
import {setSessionAccess} from '../../src/shared/auth'
import {setApiAccessToken} from '../../src/shared/api'
import {DateTime24Field} from '../../src/shared/components/DateTime24Field'
import {Modal} from '../../src/shared/ui'
import {CruisePrograms} from '../../src/features/cruises/components/CruisePrograms'
import {DepartureCruisePackages} from '../../src/domain/cruise-package/DepartureCruisePackages'
import {cruisePackageApi} from '../../src/domain/cruise-package/api'
import '../../src/styles/tokens.css'

setApiAccessToken('synthetic-component-test-token')
setSessionAccess({status:'ready',userId:'asm-test',roles:['ACTIVITY_SERVICE_MANAGER'],permissions:['TOUR_PACKAGE_MANAGE','SERVICE_UPDATE'],error:''})
const config = await fetch('/__activity_manager_fixture').then(response=>response.json())
cruisePackageApi.offers = async () => config.offers ?? []
cruisePackageApi.context = async () => config.context
const view = new URLSearchParams(location.search).get('view')
function TimeForm() {
  return <form style={{overflow:'hidden',border:'1px solid',borderRadius:12,width:'min(370px, 95vw)',marginLeft:'auto',padding:16,boxSizing:'border-box'}}>
    <DateTime24Field id="activity-end" label="Kết thúc hoạt động (giờ tàu)" defaultValue="2026-12-18T08:00"/>
    <button type="button">Sau bộ chọn giờ</button>
  </form>
}
const element = <>
  {view==='packages' ? <DepartureCruisePackages cruiseId="cruise-test" onChanged={()=>{}}/>
    : view==='program' ? <CruisePrograms cruiseId="cruise-test" departure="2026-12-18T00:00:00Z" arrival="2026-12-20T00:00:00Z" programWork initialKind="serving-windows" onChanged={()=>{}}/>
      : view==='modal' ? <Modal title="Sửa hoạt động" onClose={()=>{}}><TimeForm/></Modal> : <TimeForm/>}
</>
createRoot(document.getElementById('root')!).render(<RouterProvider router={createMemoryRouter([{path:'*',element}])}/> )
