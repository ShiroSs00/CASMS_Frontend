import {chromium,expect} from '@playwright/test'
import fs from 'node:fs/promises'
import path from 'node:path'
const out=path.resolve('../reports/product-ux-v2'),browser=await chromium.launch({headless:true}),results=[]
try{
 for(const role of ['ADMIN','SHIP_MANAGER'])for(const [width,height] of [[1440,900],[390,844]]){
  const page=await browser.newPage({viewport:{width,height},reducedMotion:'reduce'})
  const requests=[]
  await page.route('**/api/**',async route=>{
   const req=route.request(),p=new URL(req.url()).pathname;if(!p.startsWith('/api/'))return route.continue()
   expect(req.method()).toBe('GET');requests.push(p)
   const data=/\/ships\/[^/]+$/.test(p)?{shipId:'00000000-0000-4000-8000-000000000001',shipName:'Tàu kiểm chứng UX',shipCode:'FIXTURE-SHIP',status:'DRAFT',totalCapacity:100,totalDecks:1}:p.endsWith('/areas')?[]:{content:[],totalPages:0,totalElements:0,number:0}
   return route.fulfill({json:{success:true,data}})
  })
  await page.goto(`http://127.0.0.1:5174/playwright/product-ux-v2/ship.html?role=${role}`)
  const decks=page.getByRole('tab',{name:'Boong',exact:true}),cabins=page.getByRole('tab',{name:'Cabin',exact:true})
  await expect(decks).toHaveAttribute('aria-selected','true')
  await expect(page.getByRole('tab',{name:'Mô hình 3D',exact:true})).toHaveCount(0)
  await decks.focus();await page.keyboard.press('ArrowRight');await expect(cabins).toBeFocused()
  await expect(decks).toHaveAttribute('aria-selected','true');await page.keyboard.press('Enter')
  await expect(cabins).toHaveAttribute('aria-selected','true');await expect(page.getByRole('tabpanel')).toHaveAttribute('aria-labelledby','ship-structure-tab-cabins')
  await page.screenshot({path:`${out}/after-ship-${role}-${width}.png`,fullPage:true})
  results.push({role,width,height,staleSubResolved:'decks',keyboardSelected:'cabins',requests,synthetic:true})
  await page.close()
 }
}finally{await browser.close();await fs.writeFile(`${out}/ship-results.json`,JSON.stringify(results,null,2))}
console.log(JSON.stringify(results))
