import {chromium,expect} from '@playwright/test'
import fs from 'node:fs/promises'
const phase='after',browser=await chromium.launch({headless:true}),results=[]
const id='11111111-1111-4111-8111-111111111111',port='22222222-2222-4222-8222-222222222222',ship='33333333-3333-4333-8333-333333333333'
const days=[{dayNumber:1,dayRole:'DEPARTURE',dayType:'SEA_DAY',title:'Khởi hành',departurePortId:port,departurePortName:'Cảng fixture',plannedDepartureTime:'08:00',shipTimeZoneId:'Asia/Ho_Chi_Minh'},{dayNumber:2,dayRole:'FINAL_PORT',dayType:'PORT_DAY',title:'Trở về',shipTimeZoneId:'Asia/Ho_Chi_Minh'}]
try{for(const [width,height] of [[1440,900],[1366,768],[1280,720],[1024,768],[768,1024],[430,932],[390,844],[360,800]]){
 const page=await browser.newPage({viewport:{width,height},reducedMotion:'reduce'}),network=[];let createPayload=null,saved=null,createKey=null;const errors=[];page.on('pageerror',error=>errors.push(error.message))
 await page.route('**/api/**',route=>{
  const req=route.request(),p=new URL(req.url()).pathname;if(!p.startsWith('/api/'))return route.continue();network.push({path:p,method:req.method(),body:req.method()==='POST'?req.postDataJSON():undefined})
  let data
  if(p.endsWith('/eligible-sources'))data={content:[{versionId:id,tripId:id,tripCode:'FIXTURE-TRIP',tripName:'Hải trình tạo chuyến',versionNumber:1,revision:4,durationDays:2,durationNights:1}],number:0,size:10,totalPages:1,totalElements:1}
  else if(p.endsWith('/eligible-sources/'+id))data={version:{versionId:id,tripId:id,versionNumber:1,revision:4,status:'PUBLISHED',days,stops:[],entries:[]},trip:{tripId:id,tripCode:'FIXTURE-TRIP',name:'Hải trình tạo chuyến',status:'ACTIVE',durationGroup:'SHORT',durationDays:2,durationNights:1,earliestDeparture:'08:00',latestDeparture:'20:00'}}
  else if(p.endsWith('/ports')||p.endsWith('/ports/active'))data=[{portId:port,portName:'Cảng fixture',status:'ACTIVE',countryCode:'VN',timeZoneId:'Asia/Ho_Chi_Minh'}]
  else if(p.endsWith('/preview-schedule')){const body=req.postDataJSON(),start=new Date(body.departureDatetime),end=new Date(start.getTime()+86400000);data={sourceTripId:id,sourceTripCode:'FIXTURE-TRIP',sourceTripName:'Hải trình tạo chuyến',sourceVersionId:id,sourceVersionRevision:4,sourceVersionNumber:1,departureDatetime:start.toISOString(),returnDatetime:end.toISOString(),departurePortId:port,returnPortId:port,departurePortName:'Cảng fixture',returnPortName:'Cảng fixture',durationDays:2,durationNights:1,materialized:false,warnings:[],days:days.map((day,i)=>({...day,calendarDate:new Date(start.getTime()+i*86400000).toISOString().slice(0,10),stops:[],entries:[]}))}}
  else if(p.endsWith('/eligible-ships')){const body=req.postDataJSON();data={sourceVersionId:id,sourceVersionRevision:4,departureDatetime:body.departureDatetime,returnDatetime:new Date(Date.parse(body.departureDatetime)+86400000).toISOString(),expectedPassengerCount:body.expectedPassengerCount,ships:[{shipId:ship,shipName:'Tàu Hạ Long fixture',shipCode:'FIXTURE-SHIP',totalCapacity:100,status:'READY'}]}}
  else if(p==='/api/cruise'&&req.method()==='POST'){
   createPayload=req.postDataJSON();createKey=req.headers()['idempotency-key']
   saved={...createPayload,cruiseId:'44444444-4444-4444-8444-444444444444',cruiseCode:'FIXTURE-SAVED',cruiseType:'MULTI_DAYS',status:'DRAFT',sourceTripId:id,sourceTripCode:'FIXTURE-TRIP',sourceVersionNumber:1,returnDatetime:'2031-12-21T01:30:00Z',returnPortId:port,revision:1,createdAt:'2031-12-01T00:00:00Z',updatedAt:'2031-12-01T00:00:00Z',ship:{shipId:ship,shipName:'Tàu Hạ Long fixture',shipCode:'FIXTURE-SHIP',status:'READY',totalCapacity:100,totalDecks:2,commissionDate:null,createdAt:'2031-01-01T00:00:00Z',updatedAt:'2031-01-01T00:00:00Z'},departurePort:{portId:port,portName:'Cảng fixture',portCode:'FIXTURE'},returnPort:{portId:port,portName:'Cảng fixture',portCode:'FIXTURE'}}
   return route.fulfill({json:{success:true,data:saved}})
  }
  else if(saved&&p==='/api/cruise/'+saved.cruiseId)data=saved
  else return route.fulfill({status:503,json:{success:false,message:'Nguồn bổ sung chưa được kiểm chứng trong fixture tạo chuyến'}})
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
 await page.screenshot({path:`../reports/product-ux-v2/r01/departure-create-${width}.png`,fullPage:true})
 await page.getByRole('button',{name:'Tạo chuyến khởi hành',exact:true}).click()
 await expect.poll(()=>createPayload).not.toBeNull()
 expect(createPayload.sourceVersionId).toBe(id);expect(createPayload.shipId).toBe(ship);expect(createPayload.expectedPassengerCount).toBe(20)
 expect(createPayload.departureDatetime).toBe('2031-12-20T01:30:00.000Z');expect(createPayload.expectedSourceVersionRevision).toBe(4);expect(createKey).toMatch(/^[\da-f-]{36}$/i)
 await expect(page.getByRole('heading',{name:saved.cruiseName,exact:true})).toBeVisible()
 await expect(page.getByRole('tab',{name:'Tổng quan',exact:true})).toBeVisible()
 await expect(page.getByRole('tabpanel').getByText('Tàu Hạ Long fixture',{exact:true})).toBeVisible()
 await expect.poll(()=>network.filter(row=>row.method==='GET'&&row.path==='/api/cruise/'+saved.cruiseId).length).toBeGreaterThan(0)
 expect(network.filter(row=>row.method==='POST'&&row.path==='/api/cruise')).toHaveLength(1)
 expect(errors).toEqual([])
 await page.screenshot({path:`../reports/product-ux-v2/r01/departure-readback-${width}.png`,fullPage:true})
 const overflow=await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1);expect(overflow).toBe(false)
 results.push({width,height,formY,network,createPayload,overflow,synthetic:true,successfulCreateAndReadback:true,createKey,errors,scope:"Synthetic persisted record and actual CRM readback; supplementary sources intentionally fail closed; no production write"});await page.close()
}}finally{await browser.close();await fs.writeFile(`../reports/product-ux-v2/r01/departure-readback.json`,JSON.stringify(results,null,2))}console.log(JSON.stringify(results.map(item=>{const row={...item};delete row.network;return row})))
