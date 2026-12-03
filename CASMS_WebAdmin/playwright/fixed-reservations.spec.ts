import {test,expect} from '@playwright/test'
const window={id:'window-1',cruiseId:'cruise-test',serviceId:'spa-1',serviceName:'Chăm sóc spa',requiresSchedule:true,timeZoneId:'Asia/Ho_Chi_Minh',startsAt:'2030-12-18T02:00:00Z',endsAt:'2030-12-18T05:00:00Z',requiredStaffCount:2,status:'ACTIVE',portName:null}
const draft={id:'slot-1',startsAt:window.startsAt,endsAt:'2030-12-18T03:00:00Z',timeZoneId:window.timeZoneId,capacity:3,reserved:0,remaining:3,status:'DRAFT',available:false,blocker:'DRAFT',poolCapacity:null,poolAllocated:false}
const second={...draft,id:'slot-2',startsAt:'2030-12-18T03:00:00Z',endsAt:'2030-12-18T04:00:00Z',status:'OPEN',available:true,blocker:null,reserved:2,remaining:1}
test.beforeEach(async({page})=>{
  await page.route('**/api/**',route=>{
    const path=new URL(route.request().url()).pathname
    if(!path.startsWith('/api/'))return route.continue()
    const data=path.endsWith('/operational-windows')?[window]:path.endsWith('/preview')?[{...draft,id:null,blocker:'NOT_GENERATED',status:'PREVIEW'},second]:[draft,second]
    return route.fulfill({json:{success:true,data}})
  })
})
for(const width of [1440,390])test(`OPS understands slots and closes without losing bookings at ${width}px`,async({page})=>{
  await page.setViewportSize({width,height:900})
  await page.goto('/playwright/component-fixtures/fixed-reservations.html')
  if(width>700){ await expect(page.getByRole('table',{name:'Danh sách lượt đặt dịch vụ'})).toBeVisible(); await expect(page.getByRole('cell',{name:'2/3',exact:true})).toBeVisible() }
  else { await expect(page.getByRole('heading',{name:'18/12/2030 · 10:00–11:00'})).toBeVisible() }
  await page.screenshot({path:test.info().outputPath('list.png'),fullPage:true})
  await page.getByRole('button',{name:'Tạm đóng nhận đặt',exact:true}).click()
  const modal=page.getByRole('dialog',{name:'Tạm đóng nhận đặt',exact:true})
  await expect(modal.getByText('Dừng nhận khách mới cho lượt này. Các yêu cầu đã đặt và chỗ đang giữ vẫn được giữ nguyên.')).toBeVisible()
  await page.route('**/booking-status',async route=>{
    expect(route.request().method()).toBe('PUT');expect(route.request().postDataJSON()).toEqual({open:false})
    return route.fulfill({json:{success:true,data:{...second,status:'CLOSED',available:false,blocker:'CLOSED'}}})
  })
  await modal.getByRole('button',{name:'Xác nhận tạm đóng'}).click()
  await expect(modal).toHaveCount(0)
  await expect(page.getByText('Đã dừng nhận khách mới. Các yêu cầu đã đặt được giữ nguyên.')).toBeVisible()
})
test('preview, generate body, draft outcome, and retained location after server rejection',async({page})=>{
  await page.goto('/playwright/component-fixtures/fixed-reservations.html')
  await page.getByRole('button',{name:'Xem trước các lượt'}).click()
  await page.getByLabel('Địa điểm phục vụ khách *',{exact:true}).fill('Spa tầng 3')
  let attempts=0
  await page.route('**/reservation-slots',route=>{
    if(route.request().method()!=='POST')return route.fulfill({json:{success:true,data:[draft,second]}})
    expect(route.request().postDataJSON()).toEqual({location:'Spa tầng 3'})
    attempts++
    return attempts===1?route.fulfill({status:409,json:{success:false,code:'FIXED_SLOT_OVERLAP',message:'conflict'}}):route.fulfill({json:{success:true,data:[draft,second]}})
  })
  await page.getByRole('button',{name:'Tạo các lượt chưa có'}).click()
  await expect(page.getByLabel('Địa điểm phục vụ khách *',{exact:true})).toHaveValue('Spa tầng 3')
  await expect(page.getByText('Đã có lượt đặt trùng giờ. Tải lại danh sách và kiểm tra các lượt hiện có.')).toBeVisible()
  await page.getByRole('button',{name:'Tạo các lượt chưa có'}).click()
  await expect(page.getByText('Đã tạo lượt. Các lượt mới chưa mở nhận đặt.')).toBeVisible()
})
test('network failure requires readback before generate retry',async({page})=>{
  await page.goto('/playwright/component-fixtures/fixed-reservations.html')
  await page.getByRole('button',{name:'Xem trước các lượt'}).click()
  await page.getByLabel('Địa điểm phục vụ khách *',{exact:true}).fill('Spa tầng 3')
  await page.route('**/reservation-slots',route=>route.request().method()==='POST'?route.fulfill({status:503,json:{success:false,message:'offline'}}):route.fulfill({json:{success:true,data:[draft,second]}}))
  await page.getByRole('button',{name:'Tạo các lượt chưa có'}).click()
  await expect(page.getByRole('button',{name:'Tạo các lượt chưa có'})).toBeDisabled()
  await page.getByRole('button',{name:'Đối chiếu kết quả vừa thực hiện'}).click()
  await expect(page.getByText('Đã đối chiếu danh sách hiện tại. Kiểm tra các lượt trước khi tiếp tục.')).toBeVisible()
})
test('draft cruise can prepare but cannot open; read-only OPS has no writes; ASM has no slot workspace',async({page})=>{
  await page.goto('/playwright/component-fixtures/fixed-reservations.html?status=DRAFT')
  await expect(page.getByRole('button',{name:'Mở nhận đặt',exact:true})).toBeDisabled()
  await expect(page.getByRole('button',{name:'Xem trước các lượt'})).toBeEnabled()
  await page.goto('/playwright/component-fixtures/fixed-reservations.html?readonly=1')
  await expect(page.getByRole('table')).toBeVisible()
  await expect(page.getByRole('button',{name:'Xem trước các lượt'})).toHaveCount(0)
  await page.goto('/playwright/component-fixtures/fixed-reservations.html?role=ACTIVITY_SERVICE_MANAGER')
  await expect(page.getByRole('heading',{name:'Lượt đặt dịch vụ',exact:true})).toHaveCount(0)
})
