import {chromium,expect} from '@playwright/test'
import fs from 'node:fs/promises'
const browser=await chromium.launch({headless:true}),results=[]
try{for(const role of ['ADMIN','SHIP_MANAGER'])for(const [width,height] of [[1440,900],[390,844]]){
 const page=await browser.newPage({viewport:{width,height},reducedMotion:'reduce'}),network=[];let failing=true
 await page.route('**/api/**',route=>{
  const req=route.request(),p=new URL(req.url()).pathname;if(!p.startsWith('/api/'))return route.continue();expect(req.method()).toBe('GET');network.push(p)
  if(p.endsWith('/model'))return route.fulfill({status:failing?503:404,json:{success:false,message:failing?'Lỗi mô hình giả lập':'No active model on this ship'}})
  const data=/\/ships\/[^/]+$/.test(p)?{shipId:'00000000-0000-4000-8000-000000000001',shipName:'Tàu kiểm chứng UX',shipCode:'FIXTURE-SHIP',status:'DRAFT',totalCapacity:100,totalDecks:1}:p.endsWith('/areas')||p.endsWith('/ble-anchors')?[]:{content:[],totalPages:0,totalElements:0,number:0}
  return route.fulfill({json:{success:true,data}})
 })
 await page.goto(`http://127.0.0.1:5174/playwright/product-ux-v2/ship.html?role=${role}&viewer`)
 await expect(page.getByText('Chưa tải được dữ liệu',{exact:true})).toBeVisible()
 const model=page.getByRole('tab',{name:'Mô hình 3D',exact:true}),count=network.filter(p=>p.endsWith('/model')).length
 await model.focus();await page.keyboard.press('ArrowLeft');await expect(model).toHaveAttribute('aria-selected','true')
 expect(network.filter(p=>p.endsWith('/model')).length).toBe(count)
 failing=false;await page.getByRole('button',{name:'Thử lại',exact:true}).click()
 await expect(page.getByText('Tàu chưa có mô hình 3D',{exact:true})).toBeVisible()
 const deviceLink=page.getByRole('link',{name:'Thiết bị',exact:true});if(!await deviceLink.isVisible())await page.getByRole('button',{name:/Mở.*điều hướng|Mở menu|Điều hướng/}).first().click();await deviceLink.click()
 await expect(page.getByRole('heading',{name:/Thiết bị định vị BLE/}).first()).toBeVisible()
 await expect.poll(()=>network.filter(p=>p.endsWith('/ble-anchors')).length).toBe(1)
 const reads=network.filter(p=>p.endsWith('/ble-anchors')).length;expect(reads).toBe(1)
 const overflow=await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1);expect(overflow).toBe(false)
 await page.screenshot({path:`../reports/product-ux-v2/r01/ship-viewer-${role}-${width}.png`,fullPage:true})
 results.push({role,width,height,network,overflow,synthetic:true,realViewerComponent:true,model:'error→retry→no active model',arrowFocusDoesNotRemount:true,bleReads:1,limitation:'No real ship model asset; canvas rendering and synchronization mutations not accepted'});await page.close()
}}finally{await browser.close();await fs.writeFile('../reports/product-ux-v2/r01/ship-viewer.json',JSON.stringify(results,null,2))}console.log(JSON.stringify(results))
