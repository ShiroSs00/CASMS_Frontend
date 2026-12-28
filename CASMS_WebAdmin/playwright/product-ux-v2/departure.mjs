import {chromium,expect} from '@playwright/test'
import fs from 'node:fs/promises'
const phase=process.argv[2]??'after',browser=await chromium.launch({headless:true}),results=[]
const id='11111111-1111-4111-8111-111111111111',port='22222222-2222-4222-8222-222222222222',ship='33333333-3333-4333-8333-333333333333'
const days=[{dayNumber:1,dayRole:'DEPARTURE',dayType:'SEA_DAY',title:'Khởi hành',departurePortId:port,departurePortName:'Cảng fixture',plannedDepartureTime:'08:00',shipTimeZoneId:'Asia/Ho_Chi_Minh'},{dayNumber:2,dayRole:'FINAL_PORT',dayType:'PORT_DAY',title:'Trở về',shipTimeZoneId:'Asia/Ho_Chi_Minh'}]
try{for(const [width,height] of [[1440,900],[1366,768],[1280,720],[1024,768],[768,1024],[430,932],[390,844],[360,800]]){
 const page=await browser.newPage({viewport:{width,height},reducedMotion:'reduce'}),network=[];let createPayload=null
 await page.route('**/api/**',route=>{
  const req=route.request(),p=new URL(req.url()).pathname;if(!p.startsWith('/api/'))return route.continue();network.push({path:p,method:req.method(),body:req.method()==='POST'?req.postDataJSON():undefined})
  let data=[]
  if(p.endsWith('/eligible-sources'))data={content:[{versionId:id,tripId:id,tripCode:'FIXTURE-TRIP',tripName:'Hải trình tạo chuyến',versionNumber:1,revision:4,durationDays:2,durationNights:1}],number:0,size:10,totalPages:1,totalElements:1}
  else if(p.endsWith('/eligible-sources/'+id))data={version:{versionId:id,tripId:id,versionNumber:1,revision:4,status:'PUBLISHED',days,stops:[],entries:[]},trip:{tripId:id,tripCode:'FIXTURE-TRIP',name:'Hải trình tạo chuyến',status:'ACTIVE',durationGroup:'SHORT',durationDays:2,durationNights:1,earliestDeparture:'08:00',latestDeparture:'20:00'}}
  else if(p.endsWith('/ports')||p.endsWith('/ports/active'))data=[{portId:port,portName:'Cảng fixture',status:'ACTIVE',countryCode:'VN',timeZoneId:'Asia/Ho_Chi_Minh'}]
  else if(p.endsWith('/preview-schedule')){const body=req.postDataJSON(),start=new Date(body.departureDatetime),end=new Date(start.getTime()+86400000);data={sourceTripId:id,sourceTripCode:'FIXTURE-TRIP',sourceTripName:'Hải trình tạo chuyến',sourceVersionId:id,sourceVersionRevision:4,sourceVersionNumber:1,departureDatetime:start.toISOString(),returnDatetime:end.toISOString(),departurePortId:port,returnPortId:port,departurePortName:'Cảng fixture',returnPortName:'Cảng fixture',durationDays:2,durationNights:1,materialized:false,warnings:[],days:days.map((day,i)=>({...day,calendarDate:new Date(start.getTime()+i*86400000).toISOString().slice(0,10),stops:[],entries:[]}))}}
  else if(p.endsWith('/eligible-ships')){const body=req.postDataJSON();data={sourceVersionId:id,sourceVersionRevision:4,departureDatetime:body.departureDatetime,returnDatetime:new Date(Date.parse(body.departureDatetime)+86400000).toISOString(),expectedPassengerCount:body.expectedPassengerCount,ships:[{shipId:ship,shipName:'Tàu Hạ Long fixture',shipCode:'FIXTURE-SHIP',totalCapacity:100,status:'READY'}]}}
  else if(p==='/api/cruise'&&req.method()==='POST'){createPayload=req.postDataJSON();return route.fulfill({status:422,json:{success:false,message:'Từ chối tạo chuyến giả lập',errorCode:'FIXTURE_REJECTED'}})}
  return route.fulfill({json:{success:true,data}})
 })
 await page.goto('http://127.0.0.1:5174/playwright/product-ux-v2/decision-workspaces.html?departure')
 await page.getByRole('button',{name:'Chọn mẫu Hải trình tạo chuyến',exact:true}).click()
 await expect(page.locator('#cruise-name')).toBeVisible()
 await page.locator('#departure-time-date').fill('20/12/2031');await page.locator('#departure-time-date').press('Tab')
 await page.locator('#departure-time-time').fill('08:30');await page.locator('#departure-time-time').press('Tab')
 await page.locator('#departure-passengers').fill('20')
 await expect(page.getByRole('radio',{name:/Tàu Hạ Long fixture/})).toBeVisible()
 await page.locator('#departure-ship-search').fill('ha long')
 try{await page.getByRole('radio',{name:/Tàu Hạ Long fixture/}).check({timeout:3000})}catch(error){
  if(phase!=='before')throw error
  const formY=await page.locator('#cruise-name').evaluate(el=>el.getBoundingClientRect().top+scrollY)
  await page.evaluate(async()=>{window.scrollTo(0,0);await new Promise(requestAnimationFrame)})
  await page.screenshot({path:`../reports/product-ux-v2/r01/before-departure-${width}.png`,fullPage:true})
  results.push({width,height,formY,synthetic:true,blockedShipSelection:true,reason:error.message,network});await page.close();continue
 }
 await expect(page.getByRole('button',{name:'Tạo chuyến khởi hành',exact:true})).toBeEnabled()
 if(phase==='after'){
  await page.getByRole('button',{name:'Xem mẫu và hành trình',exact:true}).click();await expect(page.locator('#departure-source-review')).toBeFocused()
  await page.getByRole('button',{name:'Quay lại thông tin chuyến',exact:true}).click();await expect(page.locator('#cruise-name')).toBeFocused()
 }
 const formY=await page.locator('#cruise-name').evaluate(el=>el.getBoundingClientRect().top+scrollY)
 await page.evaluate(async()=>{window.scrollTo(0,0);await new Promise(requestAnimationFrame)})
 await page.screenshot({path:`../reports/product-ux-v2/r01/${phase}-departure-${width}.png`,fullPage:true})
 await page.getByRole('button',{name:'Tạo chuyến khởi hành',exact:true}).click()
 await expect.poll(()=>createPayload).not.toBeNull()
 expect(createPayload.sourceVersionId).toBe(id);expect(createPayload.shipId).toBe(ship);expect(createPayload.expectedPassengerCount).toBe(20)
 await expect(page.locator('#departure-passengers')).toHaveValue('20')
 const overflow=await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1);expect(overflow).toBe(false)
 results.push({width,height,formY,network,createPayload,overflow,synthetic:true,rejectedSaveRetainsDraft:true});await page.close()
}}finally{await browser.close();await fs.writeFile(`../reports/product-ux-v2/r01/${phase}-departure.json`,JSON.stringify(results,null,2))}console.log(JSON.stringify(results.map(item=>{const row={...item};delete row.network;return row})))
