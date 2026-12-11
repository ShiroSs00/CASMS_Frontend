import { chromium, expect } from '@playwright/test'
import fs from 'node:fs/promises'
const phase=process.argv[2]??'after',browser=await chromium.launch({headless:true}),rows=[]
try{for(const [role,path,target] of [['BOOKING_AGENT','/admin/bookings/lookup?reference=FIXTURE','/booking-agent/bookings/lookup?reference=FIXTURE'],['SHIP_MANAGER','/admin/ships','/ship-management/ships'],['ADMIN','/admin/ships/new',null],['SHIP_MANAGER','/admin/ships/new','/ship-management/ships/new']]){
 const page=await browser.newPage({viewport:{width:1440,height:900}})
 await page.route('**/api/**',route=>{if(!new URL(route.request().url()).pathname.startsWith('/api/'))return route.continue();return route.fulfill({json:{success:true,data:{accessToken:'synthetic-only',tokenType:'Bearer',expiresIn:3600,userId:'fixture-user',username:'Fixture',roles:[role]}}})})
 await page.goto('http://127.0.0.1:5174/playwright/product-ux-v2/navigation.html?'+new URLSearchParams({role,path}))
 const denied=page.getByRole('heading',{name:'Bạn không có quyền truy cập',exact:true})
 await expect(page.getByRole('heading',{name:/Đích được phép|Bạn không có quyền truy cập/})).toBeVisible()
 const actual=await page.getByLabel('Đường dẫn hiện tại').count()?await page.getByLabel('Đường dẫn hiện tại').innerText():null
 if(phase==='after'){if(target)expect(actual).toBe(target);else await expect(denied).toBeVisible()}
 rows.push({role,path,actual,synthetic:true});await page.screenshot({path:`../reports/product-ux-v2/r01/${phase}-navigation-${role}-${path.includes('/new')?'new':'list'}.png`,fullPage:true});await page.close()
}}finally{await browser.close();await fs.writeFile(`../reports/product-ux-v2/r01/${phase}-navigation.json`,JSON.stringify(rows,null,2))}console.log(JSON.stringify(rows))
