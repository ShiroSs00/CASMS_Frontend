import {chromium,expect} from '@playwright/test'
import fs from 'node:fs/promises'
const browser=await chromium.launch({headless:true}),results=[]
const roles=['ADMIN','SHIP_MANAGER','CRUISE_MANAGER','ACTIVITY_SERVICE_MANAGER','HR_MANAGER','OPERATIONS_MANAGER','BOOKING_AGENT','FINANCE_OFFICER','CHECKIN_STAFF','CUSTOMER_SERVICE']
try{for(const role of roles.slice(Number(process.argv[2]??0))){
 const page=await browser.newPage(),network=[],errors=[]
 page.on('pageerror',error=>errors.push(error.message))
 await page.route('**/api/**',route=>{
  const req=route.request(),p=new URL(req.url()).pathname;if(!p.startsWith('/api/'))return route.continue();network.push({path:p,method:req.method()})
  if(p==='/api/auth/login')return route.fulfill({json:{success:true,data:{accessToken:'synthetic-only',tokenType:'Bearer',expiresIn:3600,userId:'fixture-route-user',username:'Fixture',roles:[role]}}})
  return route.fulfill({status:503,json:{success:false,message:'Nguồn dữ liệu fixture chưa sẵn sàng'}})
 })
 await page.goto('http://127.0.0.1:5174/playwright/product-ux-v2/routes.html?'+new URLSearchParams({role}))
 await page.waitForFunction(()=>Boolean(window.__routeReview))
 const cases=await page.evaluate(()=>window.__routeReview.cases)
 for(let index=0;index<cases.length;index++)for(const [width,height] of [[1440,900],[390,844]]){
  const start=network.length,errorStart=errors.length;await page.setViewportSize({width,height})
  await page.evaluate(index=>window.__routeReview.open(index),index)
  await expect(page.locator('main').first()).toBeVisible()
  await page.evaluate(()=>document.fonts.ready)
  const heading=await page.locator('main h1').allTextContents(),body=(await page.locator('main').first().innerText()).slice(0,1800),overflow=await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1)
  const record={...cases[index],role,width,height,heading,body,overflow,errors:errors.slice(errorStart),network:network.slice(start),actualPath:new URL(page.url()).pathname,synthetic:true,scope:'Current router admission and unavailable-source rendering only; no successful populated task acceptance'}
  results.push(record)
  if(overflow||record.errors.length||heading.length!==1)await page.screenshot({path:`../reports/product-ux-v2/r01/route-${role}-${index}-${width}.png`,fullPage:true})
 }
 console.log(JSON.stringify({role,routes:cases.length,cases:results.filter(row=>row.role===role).length,findings:results.filter(row=>row.role===role&&(row.overflow||row.errors.length||row.heading.length!==1)).map(({pattern,width,heading,overflow,errors})=>({pattern,width,heading,overflow,errors}))}));await page.close()
}}finally{await browser.close();const file='../reports/product-ux-v2/r01/routes.json';const old=JSON.parse(await fs.readFile(file,'utf8').catch(()=>'[]'));await fs.writeFile(file,JSON.stringify([...old.filter(row=>!results.some(next=>next.role===row.role&&next.id===row.id&&next.width===row.width)),...results],null,2))}
