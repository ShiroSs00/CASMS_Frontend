import { test, expect, type Page } from '@playwright/test'
const baseline=process.env.WF_BASELINE==='1'
const id='11111111-1111-4111-8111-111111111111', ship='22222222-2222-4222-8222-222222222222', person='33333333-3333-4333-8333-333333333333'
function token(role:string){return Buffer.from('{}').toString('base64url')+'.'+Buffer.from(JSON.stringify({sub:'fixture-user',roles:[role],exp:Math.floor(Date.now()/1000)+3600})).toString('base64url')+'.fixture'}
async function fixture(page:Page,role='OPERATIONS_MANAGER'){
 page.on('pageerror',e=>console.log('PAGEERROR',e.message))
 const permissions=role==='HR_MANAGER'?['USER_READ','CRUISE_STAFF_READ','CRUISE_STAFF_ASSIGN','CRUISE_STAFF_REMOVE']:['SUPPLIER_READ','SUPPLIER_UPDATE','SHIP_READ','SHIP_CONFIGURATION_READ','CRUISE_READ','ITINERARY_APPROVE','REGULATION_READ']
 const rows:Record<string,unknown>[]=[{requirementId:id,requirementCode:'WF-OV-01',revision:2,businessVersion:1,predecessorId:null,shipId:ship,shipTypeId:null,trafficScope:'DOMESTIC',maxServicePassengers:300,minCrew:20,minHousekeeping:10,minimumRoleCounts:{CAPTAIN:1,DECK_RATING:19,HOUSEKEEPING:10},credentialRequirements:{},evidence:'Hồ sơ định biên tàu OceVie',effectiveFrom:'2036-01-01',effectiveTo:'2036-06-01',status:'ACTIVE',approvedBy:null,approvedAt:null,activatedBy:id,activatedAt:'2026-12-10T10:00:00Z',planningReady:false,operationalReady:false,dataOrigin:'OPERATIONAL',canEdit:false,canApprove:false,blockers:[],effectiveStatus:'SCHEDULED'}]
 const windows=[{windowId:id,resourceId:ship,definitionId:ship,kind:'SERVICE',name:'Hỗ trợ khách tại sảnh',startsAt:'2036-01-10T01:00:00Z',endsAt:'2036-01-10T02:00:00Z',userIds:[] as string[],requiredStaffCount:1,staff:[] as {userId:string,fullName:string}[],operationalWindow:true}]
 const mutations:Array<{path:string;body?:unknown}>=[]
 await page.route('**/api/**',async route=>{
  const req=route.request(), url=new URL(req.url())
  if (!url.pathname.startsWith('/api/')) return route.continue()
  const path=url.pathname.replace(/^\/api/,''),method=req.method()
  let data:unknown=[]
  if(path==='/auth/login'||path==='/auth/refresh')data={accessToken:token(role),tokenType:'Bearer',expiresIn:3600,userId:id,username:'fixture',roles:[role]}
  else if(path==='/auth/me')data={userId:id,username:'fixture',fullName:'Nguyễn Minh An',roles:[role],effectivePermissions:permissions}
  else if(path==='/suppliers/reference-options')data={units:['TEAM_TRIP'],crewPositions:['CAPTAIN','DECK_RATING'],housekeepingPositions:['HOUSEKEEPING']}
  else if(path==='/ships')data={content:[{shipId:ship,shipCode:'OV-01',shipName:'OceVie Star',status:'READY'}],totalPages:1}
  else if(path==='/ship-types')data={content:[],totalPages:0}
  else if(path==='/workforce-requirements'&&method==='GET')data=rows
  else if((path==='/workforce-requirements'||path.endsWith('/successors'))&&method==='POST'){
   const body=req.postDataJSON();mutations.push({path,body});const created:Record<string,unknown>={...rows[0],...body,requirementId:mutations.length === 1 ? person : ship,revision:body.intent==='SAVE_AND_APPLY'?2:1,status:body.intent==='SAVE_AND_APPLY'?'ACTIVE':'DRAFT',canEdit:body.intent!=='SAVE_AND_APPLY',effectiveStatus:body.intent==='SAVE_AND_APPLY'?'SCHEDULED':'DRAFT'};data=created;rows.push(created)
  } else if(path.startsWith('/workforce-requirements/'))data=rows.find(r=>r.requirementId===path.split('/')[2])
  else if(path==='/staff/internal-work-inbox')data=[{cruiseId:id,cruiseCode:'CR-OV-01',cruiseName:'Hành trình Vịnh Ngọc'}]
  else if(path.endsWith('/staff/work-plan'))data={windows,serviceAssignments:[],allowedActions:['ASSIGN_INTERNAL_STAFF']}
  else if(path.endsWith('/staff/candidates'))data=[{userId:person,username:'minh.an',fullName:'Nguyễn Minh An',status:'AVAILABLE'}]
  else if(path.includes('/operational-windows/')&&method==='PUT'){windows[0].userIds=[person];windows[0].staff=[{userId:person,fullName:'Nguyễn Minh An'}];mutations.push({path});return route.fulfill({status:204})}
  else if(path.endsWith('/staff'))data=[{cruiseStaffId:id,cruiseId:id,userId:person,username:'minh.an',fullName:'Nguyễn Minh An',roleInCruise:'ONBOARD_STAFF',status:'ACTIVE',assignedAt:'2036-01-01T00:00:00Z',assignedBy:null,assignedByName:null,endedAt:null,endedBy:null,endedByName:null,notes:null}]
  else if(path.endsWith('/staff/options'))data={roles:['ONBOARD_STAFF'],users:[]}
  else if(path.includes('notifications')&&path.includes('unread'))data=0
  else if(path.includes('users')||path.includes('employees')||path.includes('notifications'))data={content:[],totalPages:0,totalElements:0}
  return route.fulfill({json:{success:true,data}})
 })
 await page.goto('/login')
 await page.getByRole('textbox',{name:'Tên đăng nhập',exact:true}).fill('fixture')
 await page.getByLabel('Mật khẩu',{exact:true}).fill('Password@123')
 await page.getByRole('button',{name:'Đăng nhập',exact:true}).click()
 await page.waitForURL(u=>!u.pathname.startsWith('/login'))
 return {mutations}
}

test('catalog lifecycle, atomic save and canonical readback',async({page})=>{
 const state=await fixture(page)
 await page.goto('/operations/workforce-requirements')
 await expect(page.getByText('WF-OV-01',{exact:true})).toBeVisible()
 await page.screenshot({path:test.info().outputPath('requirements-list-1440.png'),fullPage:true,animations:'disabled'})
 if(!baseline){
  await expect(page.getByRole('button',{name:'Tạo phiên bản mới',exact:true})).toBeVisible()
  await expect(page.getByRole('button',{name:'Ngừng áp dụng',exact:true})).toBeVisible()
  await expect(page.getByRole('region',{name:'Danh sách định biên nhân lực'}).getByText('Chờ áp dụng',{exact:true})).toBeVisible()
 }
 await page.getByRole('button',{name:'Tạo định biên',exact:true}).click()
 await page.screenshot({path:test.info().outputPath('requirement-editor-1440.png'),fullPage:true,animations:'disabled'})
 if(baseline)return
 await expect(page.getByRole('button',{name:'Lưu bản nháp',exact:true})).toBeVisible()
 await page.locator('#wr-code').fill('WF-NEW-01');await page.locator('#wr-ship').selectOption(ship)
 await page.locator('#wr-pax').fill('300');await page.locator('#wr-crew').fill('20');await page.locator('#wr-hk').fill('10')
 await page.locator('#wr-from').fill('2036-06-01');await page.locator('#wr-evidence').fill('Hồ sơ định biên kiểm thử')
 await page.getByRole('button',{name:'Lưu và áp dụng',exact:true}).click()
 await expect(page.getByText('WF-NEW-01',{exact:true})).toBeVisible()
 expect(state.mutations).toHaveLength(1);expect(state.mutations[0].body.intent).toBe('SAVE_AND_APPLY')
 await page.getByRole('button',{name:'Tạo định biên',exact:true}).click()
 await page.locator('#wr-code').fill('WF-DRAFT-01');await page.locator('#wr-ship').selectOption(ship)
 await page.locator('#wr-pax').fill('300');await page.locator('#wr-crew').fill('20');await page.locator('#wr-hk').fill('10')
 await page.locator('#wr-from').fill('2036-06-01');await page.locator('#wr-evidence').fill('Hồ sơ bản nháp đã nhập đầy đủ')
 await page.getByRole('button',{name:'Lưu bản nháp',exact:true}).click()
 await expect(page.getByText('WF-DRAFT-01',{exact:true})).toBeVisible()
 expect(state.mutations).toHaveLength(2);expect(state.mutations[1].body.intent).toBe('SAVE_DRAFT')
 await page.setViewportSize({width:390,height:844});await page.reload();await page.waitForLoadState('networkidle');await page.screenshot({path:test.info().outputPath('requirements-list-390.png'),fullPage:true,animations:'disabled'})
})

test('HR assigns an internal operational window without a separate approval',async({page})=>{
 const state=await fixture(page,'HR_MANAGER')
 await page.goto('/hr/staffing?cruiseId='+id)
 if(baseline){await page.screenshot({path:test.info().outputPath('hr-workspace-1440.png'),fullPage:true,animations:'disabled'});return}
 await expect(page.getByRole('heading',{name:'Phân công nhân sự nội bộ'})).toBeVisible()
 await expect(page.getByText('Hỗ trợ khách tại sảnh',{exact:true})).toBeVisible()
 await page.screenshot({path:test.info().outputPath('hr-workspace-1440.png'),fullPage:true,animations:'disabled'})
 await page.getByRole('button',{name:'Chọn nhân sự',exact:true}).click();await page.locator('#internal-person').selectOption(person)
 await page.getByRole('button',{name:'Lưu phân công',exact:true}).click()
 await expect(page.getByRole('cell',{name:'1 / 1 / 0',exact:true})).toBeVisible()
 expect(state.mutations).toHaveLength(1)
 await expect(page.getByRole('button',{name:/Duyệt nhân lực|Phê duyệt nhân sự/})).toHaveCount(0)
 await page.setViewportSize({width:390,height:844});await page.reload();await page.waitForLoadState('networkidle');await page.screenshot({path:test.info().outputPath('hr-workspace-390.png'),fullPage:true,animations:'disabled'})
})
