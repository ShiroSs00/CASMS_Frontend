import { chromium, expect } from '@playwright/test'
import fs from 'node:fs/promises'
import path from 'node:path'
const phase=process.argv[2]??'after', origin=phase==='before'?'http://127.0.0.1:5183':'http://127.0.0.1:5173'
const out=path.resolve('../reports/product-ux-v2')
const browser=await chromium.launch({headless:true}), results=[]
const cruises=Array.from({length:8},(_,i)=>({cruiseId:`00000000-0000-4000-8000-${String(i+1).padStart(12,'0')}`,cruiseCode:`FIXTURE-${i+1}`,cruiseName:i%2?'Khám phá Đà Nẵng':'Hải trình Hạ Long',shipName:i%2?'Tàu Biển Xanh':'Tàu Di Sản',departureDatetime:`2031-05-${String(10+i).padStart(2,'0')}T01:00:00Z`,returnDatetime:`2031-05-${String(11+i).padStart(2,'0')}T10:00:00Z`,departurePortName:i%2?'Đà Nẵng':'Hạ Long',returnPortName:i%2?'Đà Nẵng':'Hạ Long',cruiseType:'MULTI_DAYS',status:'PUBLISHED'}))
try {
 for(const [width,height] of [[1440,900],[1366,768],[1280,720],[1024,768],[768,1024],[430,932],[390,844],[360,800]]){
  const page=await browser.newPage({viewport:{width,height},locale:'vi-VN',reducedMotion:'reduce'})
  page.on('pageerror',error=>console.error('Browser:',error.message))
  let fail=false;const network=[]
  await page.route('**/api/**',async route=>{
    const req=route.request(),url=new URL(req.url())
    if(!url.pathname.startsWith('/api/'))return route.continue()
    network.push({method:req.method(),path:url.pathname,status:fail?503:200})
    if(req.method()!=='GET')throw new Error('Unexpected mutation in read-only UX test')
    if(url.pathname.endsWith('/cruise'))return route.fulfill({status:fail?503:200,json:fail?{success:false,message:'Synthetic unavailable'}:{success:true,data:{content:cruises,number:0,totalPages:1,totalElements:cruises.length}}})
    return route.fulfill({status:401,json:{success:false,message:'Synthetic unauthenticated'}})
  })
  await page.goto(origin+'/cruises?sort=title')
  try { await expect(page.getByRole('article')).toHaveCount(6) } catch(error) { console.error(JSON.stringify(network),await page.locator('body').innerText());throw error }
  await page.evaluate(()=>document.fonts.ready)
  const resultsY=await page.getByRole('region',{name:'Danh sách hành trình'}).evaluate(el=>el.getBoundingClientRect().top+scrollY)
  await page.screenshot({path:`${out}/${phase}-catalogue-${width}.png`,fullPage:true})
  const query=page.getByRole('searchbox');await query.fill('ha long');await page.getByRole('button',{name:'Tìm hải trình',exact:true}).click()
  await expect(page.getByRole('article')).toHaveCount(phase==='after'?4:0)
  const accentMatches=await page.getByRole('article').count()
  if(phase==='after'){
   const sourceOrder=await page.locator('main').evaluate(el=>{
     const sort=el.querySelector('select[id$="-sort"]'),lookup=el.querySelector('a[class*="lookupLink"]')
     return Boolean(sort&&lookup&&(sort.compareDocumentPosition(lookup)&Node.DOCUMENT_POSITION_FOLLOWING))
   });expect(sourceOrder).toBe(true)
   await expect(page.getByRole('article')).toHaveCount(4)
   await page.getByRole('button',{name:'Từ khóa: ha long ×'}).click()
   if(width<=900)await page.getByText('Lọc hải trình',{exact:true}).click()
   await page.getByRole('button',{name:'Tàu Di Sản',exact:true}).click()
   await expect(page.getByRole('article')).toHaveCount(4)
   await page.getByRole('button',{name:'Đặt lại',exact:true}).click()
   expect(new URL(page.url()).searchParams.get('sort')).toBe('title')
   await expect(page.getByRole('article')).toHaveCount(6)
   await page.goBack();await expect(page.getByRole('article')).toHaveCount(4)
   await page.goForward();await expect(page.getByRole('article')).toHaveCount(6)
   await query.fill('no-synthetic-match');await page.getByRole('button',{name:'Tìm hải trình',exact:true}).click()
   await expect(page.getByText('Không tìm thấy hải trình khớp bộ lọc',{exact:true})).toBeVisible()
   await page.getByRole('button',{name:'Xóa bộ lọc',exact:true}).click()
   fail=true;await page.reload()
   await expect(page.getByText('Không tải được danh mục hải trình',{exact:true})).toBeVisible()
   fail=false;await page.getByRole('button',{name:'Thử lại',exact:true}).click()
   await expect(page.getByRole('article')).toHaveCount(6)
  }
  const overflow=await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1)
  expect(overflow).toBe(false)
  results.push({phase,width,height,resultsY,accentMatches,overflow,network,synthetic:true});await page.close()
 }
}finally{await browser.close();await fs.writeFile(`${out}/${phase}-catalogue-results.json`,JSON.stringify(results,null,2))}
console.log(JSON.stringify(results.map(({network,...row})=>({...row,requests:network.length}))))
