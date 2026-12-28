import {chromium,expect} from '@playwright/test'
import fs from 'node:fs/promises'
const phase='after',browser=await chromium.launch({headless:true}),results=[],baseline=process.argv.includes('baseline'),warningsOnly=process.argv.includes('warnings')
const ship='11111111-1111-4111-8111-111111111111',area='22222222-2222-4222-8222-222222222222',terminal='33333333-3333-4333-8333-333333333333'
try{for(const outcome of ['match','missing','different','read-error','stale','duplicate','malformed','lost-response'])for(const [width,height] of [[1440,900],[1366,768],[1280,720],[1024,768],[768,1024],[430,932],[390,844],[360,800]]){
 if(warningsOnly&&(width!==390||outcome==='match'))continue
 if(['stale','duplicate','malformed','lost-response'].includes(outcome)&&![1440,390].includes(width))continue
 const page=await browser.newPage({viewport:{width,height},reducedMotion:'reduce'}),network=[];let mode='normal',payload=null,saved=null;const errors=[];page.on('pageerror',error=>errors.push(error.message))
 await page.route('**/api/**',route=>{
  const req=route.request(),p=new URL(req.url()).pathname;if(!p.startsWith('/api/'))return route.continue();network.push({path:p,method:req.method()})
  if(req.method()==='PUT'){payload=req.postDataJSON();saved={stationId:'44444444-4444-4444-8444-444444444444',shipId:ship,areaId:area,terminalId:terminal,revision:1,placementReady:true};if(outcome==='lost-response')return route.abort('failed');return route.fulfill({json:{success:true,data:saved}})}
  if(p.endsWith('/stations')){
   if(saved&&outcome==='read-error'&&mode!=='recovered')return route.fulfill({status:503,json:{success:false,message:'Không đọc được station sau lưu'}})
   const data=saved&&mode!=='recovered'&&outcome==='stale'?[{...saved,revision:0}]:saved&&mode!=='recovered'&&outcome==='duplicate'?[saved,saved]:saved&&mode!=='recovered'&&outcome==='malformed'?[null]:!saved||outcome==='missing'&&mode!=='recovered'?[]:outcome==='different'&&mode!=='recovered'?[{...saved,terminalId:'55555555-5555-4555-8555-555555555555',revision:2}]:[saved]
   return route.fulfill({json:{success:true,data}})
  }
  if((mode==='error'&&(p.endsWith('/areas')||p.endsWith('/pos-terminals')))||(mode==='pos-error'&&p.endsWith('/pos-terminals')))return route.fulfill({status:503,json:{success:false,message:'Lỗi dữ liệu tàu fixture'}})
  let data=[]
  if(p.endsWith('/ships'))data={content:[{shipId:ship,shipName:'Tàu fixture',shipCode:'SHIP-FIXTURE',status:'READY'}],totalPages:1,totalElements:1,number:0}
  else if(p.endsWith('/offerings'))data=[{offeringId:'offering',code:'FIXTURE-SPA',serviceId:'service',activityId:null,excursionId:null,workforcePosition:null,shipId:null,areaId:null,unit:'SESSION',unitCost:100000,currency:'VND',maxQuantity:null,terms:null,costComponent:'ALL_IN'}]
  else if(p.endsWith('/areas'))data=mode==='empty'?[]:[{id:area,shipId:ship,name:'Khu chăm sóc sức khỏe',kind:'SPA',deckId:'deck',deckName:'Boong chính',deckNumber:1}]
  else if(p.endsWith('/pos-terminals'))data=mode==='empty'?[]:[{terminalId:terminal,name:'Máy thu ngân Spa',code:'POS-SPA',areaId:area,enabled:true,permissions:['SERVICE_READ']},{terminalId:'disabled',name:'Máy đã ngừng',code:'DISABLED',areaId:area,enabled:false,permissions:[]}]
  return route.fulfill({json:{success:true,data}})
 })
 await page.goto('http://127.0.0.1:5174/playwright/product-ux-v2/index.html?supplier=stations')
 await page.locator('#station-ship').selectOption(ship)
 try{await expect(page.locator('#station-area')).toHaveJSProperty('tagName','SELECT')}catch(error){console.error(network,await page.locator('main').innerText());throw error}
 if(phase==='after')await page.locator('#station-area-search').fill('cham soc')
 await page.locator('#station-area').selectOption(area)
 if(phase==='after')await page.locator('#station-pos-search').fill('spa')
 await expect(page.locator('#station-pos option[value="disabled"]')).toHaveCount(0)
 await page.locator('#station-pos').selectOption(terminal)
 if(phase==='after'){
  await page.locator('#station-area-search').fill('khong co ket qua');await expect(page.locator('#station-area')).toHaveValue(area)
  await page.locator('#station-pos-search').fill('khong co ket qua');await expect(page.locator('#station-pos')).toHaveValue(terminal)
 }
 await page.evaluate(async()=>{window.scrollTo(0,0);await new Promise(requestAnimationFrame)})
 await page.screenshot({path:`../reports/product-ux-v2/r01/station-readback-form-${width}.png`,fullPage:true})
 await page.getByRole('button',{name:'Lưu cấu hình station',exact:true}).click()
 await expect.poll(()=>payload).not.toBeNull();expect(payload).toEqual({areaId:area,terminalId:terminal,expectedRevision:0})
 await expect(page.locator('#station-area')).toHaveValue(area);await expect(page.locator('#station-pos')).toHaveValue(terminal)
 if(outcome==='match'){
  await expect(page.getByText('Đã lưu station',{exact:true})).toBeVisible();await expect(page.locator('#station-revision')).toHaveValue('1')
 }else{
  if(baseline){await expect(page.getByText('Đã lưu station',{exact:true})).toBeVisible();await page.screenshot({path:`../reports/product-ux-v2/r01/station-readback-false-success-${outcome}-${width}.png`,fullPage:true});console.log('REPRODUCED_FALSE_SUCCESS',outcome,width);break}
  await expect(page.getByText('Đã lưu station',{exact:true})).toHaveCount(0)
  await expect(page.getByText('Chưa xác định kết quả lưu',{exact:true})).toBeVisible()
  await expect(page.getByRole('button',{name:'Lưu cấu hình station',exact:true})).toBeDisabled()
  expect(network.filter(row=>row.method==='PUT')).toHaveLength(1)
  await page.screenshot({path:`../reports/product-ux-v2/r01/station-readback-warning-${outcome}-${width}.png`,fullPage:true})
  mode='recovered';await page.getByRole('button',{name:'Đối chiếu cấu hình',exact:true}).click()
  await expect(page.getByText('Đã lưu station',{exact:true})).toBeVisible();await expect(page.locator('#station-revision')).toHaveValue('1')
 }
 expect(network.filter(row=>row.method==='PUT')).toHaveLength(1);expect(errors).toEqual([])
 await page.screenshot({path:`../reports/product-ux-v2/r01/station-readback-${outcome}-${width}.png`,fullPage:true})
 const overflow=await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1);expect(overflow).toBe(false)
 results.push({phase,width,height,network,payload,overflow,synthetic:true,outcome,errors,canonicalReadback:true,noResend:true});await page.close()
}}finally{await browser.close();await fs.writeFile(`../reports/product-ux-v2/r01/station-readback${baseline?"-baseline":warningsOnly?"-warnings":""}.json`,JSON.stringify(results,null,2))}console.log(JSON.stringify(results.map(item=>{const row={...item};delete row.network;return row})))
