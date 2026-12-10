import {chromium,expect} from '@playwright/test'
import fs from 'node:fs/promises'
const browser=await chromium.launch({headless:true}),results=[]
try{for(const module of ['crm','asm'])for(const [width,height] of [[1440,900],[390,844]]){
 const page=await browser.newPage({viewport:{width,height},reducedMotion:'reduce'}),network=[],errors=[]
 page.on('pageerror',error=>errors.push(error.message))
 await page.route('**/api/**',route=>{
  const req=route.request(),p=new URL(req.url()).pathname;if(!p.startsWith('/api/'))return route.continue();expect(req.method()).toBe('GET');network.push(p)
  if(p==='/api/cruise/11111111-1111-4111-8111-111111111111')return route.fulfill({json:{success:true,data:{cruiseId:'11111111-1111-4111-8111-111111111111',cruiseName:'Chuyến kiểm chứng quyết định',cruiseCode:'FIXTURE-DECISION',cruiseType:'MULTI_DAYS',status:'DRAFT',departureDatetime:'2031-06-01T01:00:00Z',returnDatetime:'2031-06-03T01:00:00Z',shipId:null,departurePortId:'port',returnPortId:'port',createdAt:'2031-01-01T00:00:00Z',updatedAt:'2031-01-01T00:00:00Z'}}})
  if(p==='/api/cruise-work/inbox')return route.fulfill({json:{success:true,data:[]}})
  return route.fulfill({status:503,json:{success:false,message:'Lỗi nguồn nghiệp vụ giả lập'}})
 })
 await page.goto(`http://127.0.0.1:5174/playwright/product-ux-v2/decision-workspaces.html${module==='asm'?'?asm':''}`)
 await expect(page.getByRole('heading',{name:'Chuyến kiểm chứng quyết định',exact:true})).toBeVisible()
 const labels=module==='crm'?['Tổng quan','Lịch trình','Phối hợp chuyến','Gói và giá','Quy định','Hồ sơ xét duyệt']:['Tổng quan','Chương trình','Gói và giá']
 for(const label of labels){const tab=page.getByRole('tab',{name:label,exact:true});await tab.click();await expect(tab).toHaveAttribute('aria-selected','true');await expect(page.getByRole('tabpanel').first()).toBeVisible();expect(errors).toEqual([])}
 if(module==='asm')await expect(page.getByRole('tab',{name:'Bàn giao',exact:true})).toBeDisabled()
 const overflow=await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1);expect(overflow).toBe(false)
 await page.screenshot({path:`../reports/product-ux-v2/r01/decision-${module}-${width}.png`,fullPage:true})
 results.push({module,width,height,labels,network,errors,overflow,synthetic:true,scope:'Real decision workspace identity, route-backed tabs, unavailable-source recovery and unassigned handoff guard'});await page.close()
}}finally{await browser.close();await fs.writeFile('../reports/product-ux-v2/r01/decision-workspaces.json',JSON.stringify(results,null,2))}console.log(JSON.stringify(results))
