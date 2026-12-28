import {chromium,expect} from '@playwright/test'
import fs from 'node:fs/promises'
const phase=process.argv[2]??'after',browser=await chromium.launch({headless:true}),results=[]
const ship='11111111-1111-4111-8111-111111111111',area='22222222-2222-4222-8222-222222222222',terminal='33333333-3333-4333-8333-333333333333'
try{for(const [width,height] of [[1440,900],[1366,768],[1280,720],[1024,768],[768,1024],[430,932],[390,844],[360,800]]){
 const page=await browser.newPage({viewport:{width,height},reducedMotion:'reduce'}),network=[];let mode='normal',payload=null
 await page.route('**/api/**',route=>{
  const req=route.request(),p=new URL(req.url()).pathname;if(!p.startsWith('/api/'))return route.continue();network.push({path:p,method:req.method()})
  if(req.method()==='PUT'){payload=req.postDataJSON();return route.fulfill({status:422,json:{success:false,message:'Từ chối lưu station fixture'}})}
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
 await page.screenshot({path:`../reports/product-ux-v2/r01/${phase}-stations-${width}.png`,fullPage:true})
 await page.getByRole('button',{name:'Lưu cấu hình station',exact:true}).click()
 await expect.poll(()=>payload).not.toBeNull();expect(payload).toEqual({areaId:area,terminalId:terminal,expectedRevision:0})
 await expect(page.locator('#station-area')).toHaveValue(area);await expect(page.locator('#station-pos')).toHaveValue(terminal)
 if(phase==='after'){
  mode='error';await page.reload();await page.locator('#station-ship').selectOption(ship)
  await expect(page.getByText('Chưa tải được danh mục',{exact:true}).first()).toBeVisible()
  await expect(page.locator('#station-area')).toBeDisabled()
  await expect(page.locator('#station-area-manual')).not.toBeVisible()
  mode='normal';await page.getByRole('button',{name:'Tải lại danh mục',exact:true}).first().click()
  await expect(page.locator('#station-area')).toBeEnabled();await page.locator('#station-area').selectOption(area)
  await expect(page.locator('#station-pos')).toBeEnabled()
  mode='pos-error';await page.reload();await page.locator('#station-ship').selectOption(ship)
  await expect(page.locator('#station-area')).toBeEnabled();await expect(page.locator('#station-pos')).toBeDisabled()
  mode='empty';await page.reload();await page.locator('#station-ship').selectOption(ship)
  await expect(page.getByText('Chưa có dữ liệu để chọn',{exact:true})).toHaveCount(2)
  await expect(page.locator('#station-area-manual')).not.toBeVisible()
 }
 const overflow=await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1);expect(overflow).toBe(false)
 results.push({phase,width,height,network,payload,overflow,synthetic:true,rejectedSaveRetainsDraft:true});await page.close()
}}finally{await browser.close();await fs.writeFile(`../reports/product-ux-v2/r01/${phase}-stations.json`,JSON.stringify(results,null,2))}console.log(JSON.stringify(results.map(item=>{const row={...item};delete row.network;return row})))
