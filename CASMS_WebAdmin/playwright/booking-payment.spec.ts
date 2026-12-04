import {test,expect} from '@playwright/test'
const bookingUrl='http://127.0.0.1:5193/tests/booking-payment/bp040809.html'
const order={paymentId:'p1',bookingId:'b1',bookingReference:'BP09-TEST',paymentType:'STAGE',installmentId:'i1',sequenceNo:1,stageDescription:'Đặt cọc',amountVnd:1000000,paymentCurrency:'VND',chargedAmount:1000000,paymentChannel:'VIETQR',bankName:'QA Bank',accountNumber:'000-test',accountHolderName:'TEST ONLY',transferContent:'TEST-DO-NOT-PAY',qrCodeUrl:'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7',status:'Pending',idempotencyKey:'original-key'}
test.beforeEach(async({page})=>{
  await page.route('**/api/**',route=>{
    const url=new URL(route.request().url());if(!url.pathname.startsWith('/api/'))return route.continue()
    const mode=new URL(page.url()).searchParams.get('mode')
    let data:unknown=[]
    if(url.pathname.includes('/payment/sepay/options/'))data={bookingId:'b1',bookingReference:'BP09-TEST',bookingStatus:'Draft',contractStatus:'Draft',holdExpiresAt:mode==='live'?new Date(Date.now()+1000).toISOString():'2099-01-01T00:00:00Z',currency:'VND',agreedFareAmountVnd:2000000,totalPaidAmountVnd:0,outstandingBalance:2000000,outstandingBalanceVnd:2000000,collectibleOutstanding:2000000,fullyPaid:false,vietQrEligible:true,configuredPaymentPlan:'STAGES',recommendedOption:{paymentType:'STAGE',installmentId:'i1',sequenceNo:1,label:'Đặt cọc',amount:1000000,amountVnd:1000000,currency:'VND'},fullPaymentOption:{available:true,amountVnd:2000000},activePendingOrder:mode==='mismatch'?{...order,idempotencyKey:'other-key',installmentId:'i2',sequenceNo:2}:mode==='matching'?order:null}
    if(url.pathname.includes('/payment/sepay/status/'))data={paymentId:'p1',bookingId:'b1',status:'Pending',currency:'VND',requestedAmount:1000000}
    if(url.pathname==='/api/payment/booking/b1')data=[{paymentId:'p1',bookingId:'b1',status:'PartiallyRefunded',currency:'VND',requestedAmount:1000000,confirmedAmount:1000000,requestedAt:'2026-12-04T01:00:00Z',paymentMethod:'Cash',operationType:'Collect',provider:'CASH',idempotencyKey:'k1'}]
    return route.fulfill({json:{success:true,data}})
  })
})
for(const width of [1440,390]){
  test(`cancelled customer and finance retain paid history at ${width}px`,async({page})=>{
    await page.setViewportSize({width,height:900})
    await page.goto(`${bookingUrl}?mode=cancelled`)
    await expect(page.getByText('Tổng tiền đã thu',{exact:true})).toBeVisible()
    await expect(page.getByText('Đã hoàn tiền',{exact:true})).toBeVisible()
    await expect(page.getByRole('list',{name:'Các đợt thanh toán'}).getByText('Đã thanh toán',{exact:true})).toBeVisible()
    const history=page.getByRole(width<600?'list':'table',{name:'Lịch sử giao dịch của đặt chỗ'})
    await expect(history).toBeVisible()
    await expect(history.getByText('Đã hoàn một phần',{exact:true})).toBeVisible()
    await expect(page.getByRole('button',{name:/tạo.*VietQR|Chấp nhận hợp đồng/})).toHaveCount(0)
    expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true)
    await page.screenshot({path:test.info().outputPath(`customer-cancelled-${width}.png`),fullPage:true})
    await page.goto('http://127.0.0.1:5194/playwright/component-fixtures/booking-finance.html')
    await expect(page.getByRole('list',{name:'Các đợt thanh toán'}).getByText('Đã thanh toán',{exact:true})).toBeVisible()
    await expect(page.getByText('Đợt theo hợp đồng riêng',{exact:true})).toBeVisible()
    await expect(page.getByText('Còn phải thu:',{exact:false})).toContainText('0 VND')
    await page.screenshot({path:test.info().outputPath(`finance-${width}.png`),fullPage:true})
  })
}
test('mismatched pending QR cannot discard original intent; matching QR can resolve it',async({page})=>{
  await page.goto(`${bookingUrl}?mode=mismatch`)
  const warning=page.getByText('Mã VietQR đang chờ bên trên thuộc khoản khác.',{exact:false})
  await expect(warning).toBeVisible()
  await page.getByRole('button',{name:'Mở lại mã VietQR đang chờ'}).click()
  expect(await page.evaluate(()=>JSON.parse(sessionStorage.getItem('ocevie.vietqr.attempt.v1:u1:b1')!).idempotencyKey)).toBe('original-key')
  await page.getByRole('button',{name:'Đóng hộp thoại'}).click()
  await expect(warning).toBeVisible()
  await page.screenshot({path:test.info().outputPath('mismatched-recovery.png'),fullPage:true})
  await page.goto(`${bookingUrl}?mode=matching`)
  await page.getByRole('button',{name:'Mở lại mã VietQR đang chờ'}).click()
  expect(await page.evaluate(()=>sessionStorage.getItem('ocevie.vietqr.attempt.v1:u1:b1'))).toBeNull()
})
test('paid draft keeps contract action; live expiry removes payment action without reload',async({page})=>{
  await page.goto(`${bookingUrl}?mode=paid`)
  await expect(page.getByRole('button',{name:'Chấp nhận hợp đồng điện tử'})).toBeVisible()
  await page.screenshot({path:test.info().outputPath('paid-contract.png'),fullPage:true})
  await page.goto(`${bookingUrl}?mode=live`)
  await expect(page.getByRole('button',{name:/Tạo.*VietQR|Thanh toán.*VietQR/})).toHaveCount(0,{timeout:7000})
  await expect(page.getByText(/Thời hạn giữ chỗ đã kết thúc|Hết hạn giữ chỗ/).first()).toBeVisible({timeout:7000})
  await page.screenshot({path:test.info().outputPath('expired.png'),fullPage:true})
})
