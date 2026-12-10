import { createRoot } from 'react-dom/client'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { ShipManagementPage } from '../../src/features/ship-deck-cabin/pages/ShipManagementPage'
import { setSessionAccess } from '../../src/shared/auth'
import { setApiAccessToken } from '../../src/shared/api'
import { AdminRoleContext } from '../../src/shared/ui/admin-shell/admin-account-context'
import { ShipViewerContext } from '../../src/features/ship-deck-cabin/ship-types/viewer-context'
import { ShipRecordViewer, ShipBlePanel, StoredDesignViewer } from '../../src/features/ship-model-viewer/ModelViewerPage'
import '../../src/styles/fonts.css'
import '../../src/styles/tokens.css'
import '../../src/styles/reset.css'
import '../../src/styles/global.css'
const role=new URLSearchParams(location.search).get('role')==='ADMIN'?'ADMIN':'SHIP_MANAGER'
const prefix=role==='ADMIN'?'/admin':'/ship-management'
const viewer=new URLSearchParams(location.search).has('viewer')
setSessionAccess({status:'ready',userId:`synthetic-ux-${role}`,roles:[role],permissions:['SHIP_READ','DECK_READ','CABIN_READ','SHIP_CONFIGURATION_READ',...(viewer?['SHIP_MODEL_READ','BLE_ANCHOR_READ']:[])],error:''})
setApiAccessToken('synthetic-ship-fixture-only')
const content=<ShipManagementPage />
const element=<AdminRoleContext.Provider value={[role]}>{viewer?<ShipViewerContext.Provider value={{DesignViewer:StoredDesignViewer,RecordViewer:ShipRecordViewer,BleDevicePanel:ShipBlePanel,readBundle:async()=>{throw Error('Not available in read-only fixture')},fingerprint:async()=>''}}>{content}</ShipViewerContext.Provider>:content}</AdminRoleContext.Provider>
createRoot(document.getElementById('root')!).render(<RouterProvider router={createMemoryRouter([{path:`${prefix}/ships/:id`,element}],{initialEntries:[`${prefix}/ships/00000000-0000-4000-8000-000000000001?tab=structure&sub=model`]})}/> )
