import {chromium,expect} from '@playwright/test'
import fs from 'node:fs/promises'
const browser=await chromium.launch({headless:true}),results=[]
try{for(const module of ['asm','ops','insurance','finance','ship','hr','admin'].slice(Number(process.argv[2]??0)))for(const [width,height] of [[1440,900],[1366,768],[1280,720],[1024,768],[768,1024],[430,932],[390,844],[360,800]]){
 const page=await browser.newPage({viewport:{width,height},reducedMotion:'reduce'}),network=[],errors=[];let mode='empty'
 page.on('pageerror',error=>errors.push(error.message))
 await page.route('**/api/**',route=>{
  const req=route.request(),p=new URL(req.url()).pathname;if(!p.startsWith('/api/'))return route.continue()
  expect(req.method()).toBe('GET');network.push({method:req.method(),path:p,mode})
  if(mode==='error')return route.fulfill({status:503,json:{success:false,message:'Lỗi đọc dữ liệu giả lập'}})
  const data=p.endsWith('/booking')||p.endsWith('/planning-tasks')?{content:[],totalPages:0,totalElements:0,number:0,page:0}:[]
  return route.fulfill({json:{success:true,data}})
 })
 await page.goto(`http://127.0.0.1:5174/playwright/product-ux-v2/workspaces.html?module=${module}`)
 await expect(page.locator('main h1')).toBeVisible()
 await expect.poll(()=>network.length).toBeGreaterThan(0)
 await page.evaluate(()=>document.fonts.ready)
 await page.screenshot({path:`../reports/product-ux-v2/r01/workspace-${module}-${width}.png`,fullPage:true})
 const overflow=await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1);expect(overflow).toBe(false);expect(errors).toEqual([])
 const tabs=page.getByRole('tab');if(await tabs.count()>1){const first=tabs.first(),next=tabs.nth(1);await first.focus();await page.keyboard.press('ArrowRight');await expect(next).toBeFocused();await page.keyboard.press('Enter');await expect(next).toHaveAttribute('aria-selected','true')}
 mode='error';await page.reload();await expect(page.getByRole('alert').first()).toBeVisible()
 mode='empty';const retry=page.getByRole('button',{name:/Thử.*lại|Tải lại/}).first();await expect(retry).toBeVisible();const count=network.length;await retry.click();await expect.poll(()=>network.length).toBeGreaterThan(count)
 results.push({module,width,height,overflow,errors,network,synthetic:true,scope:'Entry workspace empty/error/retry and manual tabs only'});await page.close()
}}finally{await browser.close();const file='../reports/product-ux-v2/r01/workspaces.json';const prior=JSON.parse(await fs.readFile(file,'utf8').catch(()=>'[]'));await fs.writeFile(file,JSON.stringify([...prior.filter(old=>!results.some(row=>row.module===old.module&&row.width===old.width)),...results],null,2))}console.log(JSON.stringify(results.map(item=>{const row={...item};delete row.network;return row})))
