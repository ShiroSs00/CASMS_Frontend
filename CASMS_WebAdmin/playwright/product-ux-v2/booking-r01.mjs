import {chromium,expect} from '@playwright/test'
import {installBookingFixture} from '../../../CASMS_WebBooking/tests/helpers/booking-fixture.mjs'
import fs from 'node:fs/promises'
const phase=process.argv[2]??'after',browser=await chromium.launch({headless:true}),results=[]
try{for(const [width,height] of [[1440,900],[1366,768],[1280,720],[1024,768],[768,1024],[430,932],[390,844],[360,800]]){
 const page=await browser.newPage({viewport:{width,height},reducedMotion:'reduce'})
 await page.addInitScript(installBookingFixture,'detail-ready')
 // The current fare contract is VND; the historical helper predates that contract.
 await page.addInitScript(()=>{
  const previous=window.fetch
  window.fetch=async(input,options={})=>{
   const response=await previous(input,options),path=new URL(typeof input==='string'?input:input.url,location.href).pathname
   if(path.startsWith('/api/booking/quotes')&&response.ok){
    const json=await response.json();json.data.currency='VND'
    window.__bookingFixture.quote.currency='VND'
    return Response.json(json)
   }
   if(path==='/api/booking'&&response.ok){const json=await response.json();json.data.currency='VND';window.__bookingFixture.saved.currency='VND';return Response.json(json)}
   return response
  }
 })
 await page.goto('http://127.0.0.1:5173/cruises/10000000-0000-4000-8000-000000000001?from=%2Fcruises%3Fpage%3D2')
 await expect(page.getByRole('link',{name:'Bắt đầu đặt chỗ',exact:true}).first()).toBeVisible()
 await page.evaluate(()=>document.fonts.ready)
 await page.screenshot({path:`../reports/product-ux-v2/r01/after-booking-detail-${width}.png`,fullPage:true})
 const overflow=await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1);expect(overflow).toBe(false)
 await page.getByRole('link',{name:'Bắt đầu đặt chỗ',exact:true}).first().click()
 await expect(page.getByRole('heading',{name:'Người đi & phòng',exact:true})).toBeVisible()
 await page.getByRole('button',{name:/Cặp đôi/}).click()
 await page.getByRole('button',{name:'Tiếp tục chọn gói & cabin',exact:true}).click()
 await expect(page.locator('#person-0-farePackageOfferId')).toBeVisible()
 for(let i=0;i<2;i++){
  await page.locator(`#person-${i}-farePackageOfferId`).getByRole('button').first().click()
 }
 await page.getByRole('button',{name:/^Tự chọn phòng/}).click()
 await page.getByRole('radio').first().check()
 await page.screenshot({path:`../reports/product-ux-v2/r01/after-booking-cabin-${width}.png`,fullPage:true})
 await page.getByRole('button',{name:'Tiếp tục nhập thông tin',exact:true}).click()
 await page.locator('main button[type="submit"]').click()
 await expect(page.locator('#person-0-fullName')).toHaveAttribute('aria-invalid','true')
 await expect(page.locator('#person-0-fullName')).toBeFocused()
 for(let i=0;i<2;i++)await page.locator(`#person-${i}-fullName`).fill(i?'Nguyễn Bình':'Nguyễn An')
 await page.locator('#person-0-email').fill('fixture@example.test')
 await page.screenshot({path:`../reports/product-ux-v2/r01/after-booking-passengers-${width}.png`,fullPage:true})
 await page.locator('main button[type="submit"]').click()
 try{await expect(page.getByRole('heading',{name:'Kiểm tra đặt chỗ',exact:true})).toBeVisible()}catch(error){console.error(await page.locator('main').innerText());throw error}
 try{await expect(page.getByRole('button',{name:'Tạo đặt chỗ',exact:true})).toBeEnabled()}catch(error){console.error(await page.locator('main').innerText());throw error}
 await page.screenshot({path:`../reports/product-ux-v2/r01/${phase}-booking-review-${width}.png`,fullPage:true})
 await page.getByRole('link',{name:'Sửa thông tin hành khách',exact:true}).click()
 await expect(page.locator('#person-0-fullName')).toHaveValue('Nguyễn An')
 await page.locator('#person-0-email').fill('updated@example.test')
 await page.locator('main button[type="submit"]').click()
 await expect(page.getByRole('button',{name:'Tạo đặt chỗ',exact:true})).toBeEnabled()
 await page.getByRole('button',{name:'Tạo đặt chỗ',exact:true}).click()
 await expect(page.getByRole('checkbox')).toBeFocused()
 await page.getByRole('checkbox').check()
 if(width===360)await page.evaluate(()=>window.__bookingFixture.mode='bookingUnknown')
 await page.getByRole('button',{name:'Tạo đặt chỗ',exact:true}).click()
 await expect.poll(()=>page.evaluate(()=>window.__bookingFixture.createCount)).toBe(1)
 if(width===360){await expect(page.getByRole('button',{name:'Tạo đặt chỗ',exact:true})).toBeDisabled()}
 else {await expect(page.getByRole('heading',{name:'Đã tạo đặt chỗ — đang giữ phòng',exact:true})).toBeVisible();await expect(page.getByText('Chưa thanh toán đủ',{exact:true}).first()).toBeVisible()}
 await page.screenshot({path:`../reports/product-ux-v2/r01/${phase}-booking-${width===360?'unknown':'receipt'}-${width}.png`,fullPage:true})
 const evidence=await page.evaluate(()=>({createCount:window.__bookingFixture.createCount,quoteCount:window.__bookingFixture.quoteCount,calls:window.__bookingFixture.calls.map(({path,method})=>({path,method}))}))
 results.push({width,height,overflow,synthetic:true,detailToParty:true,passengerValidation:true,editPreserved:true,termsRequired:true,unknownOutcome:width===360,...evidence});await page.close()
}}finally{await browser.close();await fs.writeFile('../reports/product-ux-v2/r01/booking.json',JSON.stringify(results,null,2))}

