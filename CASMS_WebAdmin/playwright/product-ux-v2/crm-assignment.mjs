import {chromium,expect} from '@playwright/test'
import fs from 'node:fs/promises'
const browser=await chromium.launch({headless:true}),results=[],baseline=process.argv.includes('baseline')
const team=(id,ready)=>({teamId:id,teamCode:id,teamName:ready?'Đội phù hợp':'Đội không đủ điều kiện',teamType:'SHIP_CREW',revision:3,supplierId:'supplier',supplierName:'Đối tác fixture',offeringId:null,pricingUnit:'TRIP',unitCostVnd:'200000',currency:'VND',costComponent:'ALL_IN',status:'ACTIVE',plannedHeadcount:2,actualRosterCount:2,roleCounts:{SHIP_CREW:2},minPassengers:0,maxPassengers:100,maxCabins:null,minTripDays:1,maxTripDays:5,trafficScope:'DOMESTIC',billableDays:1,billableQuantity:1,estimatedTotalCostVnd:'200000',members:[],selectable:ready,blockers:ready?[]:['WORKFORCE_TEAM_NOT_ACTIVE'],planningReady:ready,operationalReady:ready,dataOrigin:'OPERATIONAL',planningBlockers:[],operationalBlockers:[]})
const root='/api/cruise-plans/11111111-1111-4111-8111-111111111111/supplier-workforce'
try{for(const scenario of baseline?['ack-missing']:['success','lost-match','lost-missing','lost-revision','reject','planning','ack-missing','ack-wrong-id','lost-reload'])for(const [width,height] of [[1440,900],[1366,768],[1280,720],[1024,768],[768,1024],[430,932],[390,844],[360,800]]){
 if((baseline&&width!==1440)||(!['success','lost-match'].includes(scenario)&&![1440,390].includes(width)))continue
 const page=await browser.newPage({viewport:{width,height},reducedMotion:'reduce'}),network=[],errors=[];let sent=false,recovered=false,payload=null
 page.on('pageerror',error=>errors.push(error.message))
 const selected={...team('ready',true),teamName:'Đội tàu đã kiểm chứng',members:[{memberId:'member',memberCode:'NV-FIXTURE',fullName:'Nguyễn An',positionCode:'SHIP_CREW',credentialValidUntil:'2032-12-31',credentialType:'CERTIFICATE',selectable:true,blockers:[]}]}
 if(scenario==='planning')Object.assign(selected,{operationalReady:false,planningReady:true,dataOrigin:'ESTIMATE',status:'ESTIMATE',operationalBlockers:['WORKFORCE_TEAM_NOT_ACTIVE']})
 const assignment=()=>({assignmentId:'assignment-new',teamId:'ready',teamName:selected.teamName,teamCode:'ready',teamRevisionSnapshot:scenario==='lost-revision'&&!recovered?4:3,supplierId:'supplier',offeringId:null,duty:'SHIP_CREW',memberIds:['member'],status:'CONFIRMED',headcountSnapshot:2,billableDaysSnapshot:1,pricingUnit:'TRIP',quantity:1,unitCostVnd:'200000',totalCostVnd:'200000',currency:'VND'})
 await page.route('**/api/**',route=>{
  const req=route.request(),path=new URL(req.url()).pathname;if(!path.startsWith('/api/'))return route.continue();network.push({method:req.method(),path,body:req.method()==='POST'?req.postDataJSON():undefined})
  if(path===root&&req.method()==='POST'){
   payload=req.postDataJSON();sent=true
   if(scenario==='reject')return route.fulfill({status:409,json:{success:false,message:'Phiên đội đã thay đổi',code:'WORKFORCE_TEAM_REVISION_STALE'}})
   if(scenario.startsWith('lost'))return route.abort('failed')
   return route.fulfill({json:{success:true,data:{assignmentId:scenario==='ack-wrong-id'?'foreign-assignment':'assignment-new',teamId:'ready',teamRevision:3,memberIds:['member']}}})
  }
  expect(req.method()).toBe('GET')
  const visible=sent&&scenario!=='reject'&&(!['lost-missing','ack-missing'].includes(scenario)||recovered)
  const data=path.endsWith('/options')?{managers:{finance:[],ship:[],operations:[]},companyStaff:[],offerings:[],teams:[selected,team('blocked',false)],requirement:null,requirementBlockers:[]}:{assignments:visible?[assignment()]:[],managers:{financeOfficerId:null,shipManagerId:null,operationsManagerId:null},companyStaff:[],blockers:[],requirement:null,canEditManagers:true,managerEditBlockers:[]}
  return route.fulfill({json:{success:true,data}})
 })
 await page.goto('http://127.0.0.1:5174/playwright/product-ux-v2/crm.html')
 await expect(page.getByText('Đội không đủ điều kiện',{exact:true})).toHaveCount(0)
 const select=page.getByRole('button',{name:scenario==='planning'?'Chọn đội để lập dự toán':'Phân công đội nhân sự',exact:true})
 await expect(select).toBeEnabled();await select.click();await expect.poll(()=>payload).not.toBeNull()
 expect(payload).toEqual({teamId:'ready',expectedTeamRevision:3,...(scenario==='planning'?{allowPlanningEstimate:true}:{})})
 if(baseline){await expect(select).toBeEnabled();await page.screenshot({path:'../reports/product-ux-v2/r01/crm-assignment-false-confirmation.png',fullPage:true});console.log('REPRODUCED_ACK_WITHOUT_READBACK_STILL_SELECTABLE');await page.close();continue}
 if(scenario==='reject'){
  await expect(page.getByText('Phiên bản đội nhân lực đã thay đổi trên máy chủ. Danh sách đang được tải lại; vui lòng chọn lại từ phiên bản mới nhất.',{exact:true})).toBeVisible();await expect(select).toBeEnabled()
 }else if(scenario.startsWith('lost')||scenario.startsWith('ack-')){
  if(scenario==='lost-reload')await page.reload()
  const reconcile=page.getByRole('button',{name:'Đối chiếu trạng thái',exact:true});await expect(reconcile).toBeVisible()
  if(await select.count())await expect(select).toBeDisabled()
  if(['lost-missing','lost-revision'].includes(scenario)){
   await reconcile.click();await expect(reconcile).toBeEnabled();if(await select.count())await expect(select).toBeDisabled()
   await page.screenshot({path:`../reports/product-ux-v2/r01/crm-assignment-unconfirmed-${scenario}-${width}.png`,fullPage:true})
  }
  recovered=true;await reconcile.click();await expect(reconcile).toHaveCount(0)
 }
 if(scenario!=='reject'){
  await expect(page.getByRole('table',{name:'Danh sách phân công nhân lực thuê ngoài',exact:true}).getByText(selected.teamName,{exact:true})).toBeVisible()
  await expect(page.getByRole('button',{name:'Gỡ phân công',exact:true})).toBeEnabled()
  await expect(select).toHaveCount(0)
  await expect(page.getByText(scenario==='planning'?'Lập dự toán (chưa vận hành)':'Vận hành thực tế',{exact:true}).first()).toBeVisible()
 }
 expect(network.filter(row=>row.method==='POST')).toHaveLength(1);expect(errors).toEqual([])
 const overflow=await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1);expect(overflow).toBe(false)
 await page.screenshot({path:`../reports/product-ux-v2/r01/crm-assignment-${scenario}-${width}.png`,fullPage:true})
 results.push({scenario,width,height,network,errors,overflow,payload,noDuplicate:true,synthetic:true});await page.close()
}}finally{await browser.close();await fs.writeFile(`../reports/product-ux-v2/r01/crm-assignment${baseline?'-baseline':''}.json`,JSON.stringify(results,null,2))}console.log(JSON.stringify(results.map(item=>{const row={...item};delete row.network;return row})))
