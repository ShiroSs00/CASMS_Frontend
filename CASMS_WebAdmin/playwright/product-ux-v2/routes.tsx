// Actual router + guards. Synthetic login; API reads fail explicitly in the runner.
import {createRoot} from 'react-dom/client'
import {RouterProvider} from 'react-router'
import {authSession} from '../../src/features/auth/model/auth-session'
import {setSessionAccess} from '../../src/shared/auth'
import {WORKSPACE_ROUTES,STAFF_WORKSPACES} from '../../src/shared/routing/workspace-registry'
import '../../src/styles/fonts.css'
import '../../src/styles/tokens.css'
import '../../src/styles/reset.css'
import '../../src/styles/global.css'
const role=new URLSearchParams(location.search).get('role')??'ADMIN'
const permissions=[...new Set(WORKSPACE_ROUTES.flatMap(route=>[...route.permissionRequirements.flatMap(requirement=>requirement.permissions),...(route.actionPermissions??[])]))]
const user=await authSession.login('synthetic-route-review','synthetic-route-review')
setSessionAccess({status:'ready',userId:user.id,roles:[role],permissions,error:''})
const {router}=await import('../../src/app/router')
const cases=WORKSPACE_ROUTES.filter(route=>route.allowedRoles.includes(role)).map(route=>({id:route.id,pattern:route.path,path:route.path.replace(/:[^/]+/g,'11111111-1111-4111-8111-111111111111'),label:route.breadcrumbLabel,workspace:route.workspace}))
;(window as unknown as {__routeReview:unknown}).__routeReview={cases,roles:Object.values(STAFF_WORKSPACES).map(workspace=>workspace.role),open:async(index:number)=>{await router.navigate(cases[index].path);await new Promise(requestAnimationFrame);await new Promise(requestAnimationFrame)}}
await router.navigate(cases[0].path)
createRoot(document.getElementById('root')!).render(<RouterProvider router={router}/>)
