import {chromium,expect} from '@playwright/test'
import fs from 'node:fs/promises'
const browser=await chromium.launch({headless:true}),results=[]
try{for(const [width,height] of [[1440,900],[1366,768],[1280,720],[1024,768],[768,1024],[430,932],[390,844],[360,800]]){
 const page=await browser.newPage({viewport:{width,height},reducedMotion:'reduce'}),network=[];let mode='partial',contractError=true
 await page.route('**/api/**',route=>{
  const req=route.request(),url=new URL(req.url()),p=url.pathname;if(!p.startsWith('/api/'))return route.continue();expect(req.method()).toBe('GET');network.push({path:p,query:Object.fromEntries(url.searchParams),mode})
  if(p.endsWith('/contract/print'))return contractError?route.fulfill({status:503,json:{success:false,message:'Lỗi hợp đồng giả lập'}}):route.fulfill({contentType:'text/html',body:'<!doctype html><html lang="vi"><body><h1>Hợp đồng fixture PAY-A</h1><p>Dữ liệu thử nghiệm, không phải hợp đồng thật.</p></body></html>'})
  if(p==='/api/booking/lookup'){
   expect(url.searchParams.get('reference')).toBe('PAY-A');expect(url.searchParams.get('email')).toBe('owner@example.test')
   const row={bookingId:'booking-a',bookingReference:mode==='other'?'PAY-B':'PAY-A',bookingStatus:'Confirmed',cruiseId:'cruise-a',cruiseName:'Hải trình fixture',agreedFareAmount:1000.5678,currency:'USD',requiredDepositAmount:300,paymentPlan:'DEPOSIT',contractStatus:'Accepted',totalPaidAmount:350.1234,outstandingBalance:650.4444,fullyPaid:false,installments:[{sequenceNo:1,requiredAmount:300,currency:'USD',status:'Scheduled',installmentType:'Deposit',paidAmount:300,outstandingAmount:0,paid:true},{sequenceNo:2,requiredAmount:700.5678,currency:'USD',status:'Scheduled',installmentType:'FinalFare',paidAmount:50.1234,outstandingAmount:650.4444,paid:false}],passengers:[{bookingPassengerId:'bp-a',passengerId:'p-a',fullName:'Hành khách fixture',participationStatus:'Active'}],activationToken:'synthetic-must-not-render'}
   if(mode==='missing'){delete row.totalPaidAmount;delete row.outstandingBalance;delete row.fullyPaid;row.installments=row.installments.map(item=>({...item,paidAmount:null,outstandingAmount:null,paid:null}))}
   if(mode==='paid-draft')Object.assign(row,{bookingStatus:'Draft',contractStatus:'Draft',totalPaidAmount:1000.5678,outstandingBalance:0,fullyPaid:true})
   if(mode==='invalid')row.totalPaidAmount='not-a-number'
   return route.fulfill({json:{success:true,data:row}})
  }
  return route.fulfill({status:503,json:{success:false,message:'Nguồn phụ fixture chưa có'}})
 })
 const lookup=async next=>{mode=next;await page.goto('http://127.0.0.1:5173/booking/lookup?reference=PAY-A');await page.locator('#lookup-email').fill('owner@example.test');await page.getByRole('button',{name:'Tra cứu',exact:true}).click()}
 const value=label=>page.locator('dt').filter({hasText:new RegExp('^'+label+'$')}).locator('xpath=following-sibling::dd[1]')
 await lookup('partial');await expect(value('Đã thanh toán')).toHaveText('350,1234 USD');await expect(value('Còn cần thanh toán')).toHaveText('650,4444 USD')
 await expect(page.getByText('synthetic-must-not-render')).toHaveCount(0)
 await page.evaluate(async()=>{window.scrollTo(0,0);await new Promise(requestAnimationFrame)})
 const resultY=await page.getByRole('region',{name:'Kết quả tra cứu',exact:true}).evaluate(el=>el.getBoundingClientRect().top+scrollY)
 expect(await page.getByRole('region',{name:'Kết quả tra cứu',exact:true}).evaluate(el=>Boolean(el.compareDocumentPosition(document.querySelector('aside[class*="lookupHelp"]'))&Node.DOCUMENT_POSITION_FOLLOWING))).toBe(true)
 await page.screenshot({path:`../reports/product-ux-v2/r01/after-lookup-partial-${width}.png`,fullPage:true})
 await page.getByRole('button',{name:'Xem & in hợp đồng',exact:true}).click()
 await expect(page.getByText('Không tải được hợp đồng',{exact:true})).toBeVisible()
 contractError=false;await page.getByRole('button',{name:'Tải lại hợp đồng',exact:true}).click()
 await expect(page.frameLocator('iframe[title="Hợp đồng đặt chỗ PAY-A"]').getByRole('heading',{name:'Hợp đồng fixture PAY-A',exact:true})).toBeVisible()
 await expect(page.locator('iframe[title="Hợp đồng đặt chỗ PAY-A"]')).toHaveAttribute('sandbox',/allow-same-origin/)
 await page.getByRole('dialog').getByRole('button',{name:'Đóng',exact:true}).click()
 await lookup('missing');await expect(value('Đã thanh toán')).toHaveText('Chưa cập nhật')
 await lookup('paid-draft');await expect(value('Trạng thái thanh toán')).toHaveText('Đã thanh toán đủ');await expect(page.getByText('Đặt chỗ đang chờ xác nhận',{exact:false}).first()).toBeVisible()
 for(const next of ['invalid','other']){await lookup(next);await expect(page.getByRole('region',{name:'Không tra cứu được',exact:true})).toBeVisible();await expect(page.getByRole('region',{name:'Kết quả tra cứu',exact:true})).toHaveCount(0)}
 const overflow=await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1);expect(overflow).toBe(false)
 results.push({width,height,resultY,network,overflow,synthetic:true,financialStates:['partial','missing','paid unsigned draft','invalid financial input','wrong reference'],contractErrorRetry:true,noMoneyMutation:true});await page.close()
}}finally{await browser.close();await fs.writeFile('../reports/product-ux-v2/r01/lookup.json',JSON.stringify(results,null,2))}console.log(JSON.stringify(results.map(item=>{const row={...item};delete row.network;return row})))
