import {test,before,after} from 'node:test'
import assert from 'node:assert/strict'
import {createServer} from 'vite'
import {chromium} from 'playwright'
import {fileURLToPath} from 'node:url'
const root=fileURLToPath(new URL('../',import.meta.url)), id='10000000-0000-4000-8000-000000000001', coordinator='10000000-0000-4000-8000-000000000002'
let server,browser
before(async()=>{server=await createServer({root,server:{port:5191,strictPort:true,host:'127.0.0.1'}});await server.listen();browser=await chromium.launch({headless:true})})
after(async()=>{await browser?.close();await server?.close()})
for(const width of [1440,390]) test(`tour coordinator contract, supplier-only confirmation and edit form at ${width}px`,async()=>{
 const page=await browser.newPage({viewport:{width,height:900}}), calls=[], errors=[]
 page.on('pageerror',e=>errors.push(e.message))
 await page.route(url => url.pathname.startsWith('/api/'),async route=>{
  const url=new URL(route.request().url());calls.push([url.pathname,route.request().method(),route.request().postDataJSON()])
  let data
  if(url.pathname.endsWith('/coordinator-options')) data=[{id:coordinator,name:'Nguyễn An',roleInCruise:'TOUR_COORDINATOR'}]
  else if(url.pathname.includes('/shore-excursions/'))data={shoreExcursionId:id,excursionName:'Tour bờ',status:'OPEN',maximumCapacity:20,meetingPoint:'Cảng',startTime:'2027-01-01T01:00:00Z',plannedReturnTime:'2027-01-01T03:00:00Z'}
  else data={tourGroupId:id,shoreExcursionId:id,excursionName:'Tour bờ',groupCode:'TG-R01',maximumCapacity:10,assignedPassengers:0,availableCapacity:10,status:'ASSEMBLING',supplierCoverageConfirmed:true}
  await route.fulfill({status:200,contentType:'application/json',body:JSON.stringify(data)})
 })
 await page.goto('http://127.0.0.1:5191/tests/helpers/r01-harness.html')
 await page.getByRole('button',{name:'Xác nhận tập trung',exact:true}).click()
 await page.getByRole('dialog').getByRole('button',{name:'Xác nhận',exact:true}).click()
 await page.getByText('Đã đọc kết quả',{exact:true}).waitFor()
 assert.equal(calls.filter(c=>c[0].endsWith('/confirm')&&c[1]==='PATCH').length,1)
 await page.getByRole('button',{name:'Phân công điều phối viên',exact:true}).click()
 await page.getByLabel('Nhân viên đang được phân công trên chuyến *').selectOption(coordinator)
 await page.getByRole('dialog').getByRole('button',{name:'Xác nhận',exact:true}).click()
 await page.getByRole('dialog').waitFor({state:'hidden'})
 assert.deepEqual(calls.find(c=>c[0].endsWith('/coordinator')&&c[1]==='PATCH')[2],{coordinatorUserId:coordinator})
 await page.getByLabel('Hướng dẫn viên nhà cung cấp',{exact:true}).fill('Supplier guide B')
 await page.getByRole('button',{name:'Lưu thay đổi',exact:true}).click()
 await page.waitForFunction(()=>document.querySelector('output')?.textContent?.includes('Supplier guide B'))
 const body=JSON.parse(await page.locator('output').textContent());assert.equal('guideId' in body,false)
 assert.equal(body.supplierGuideReference,'Supplier guide B')
 await page.screenshot({path:`r01-${width}.png`,fullPage:true})
 assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true, JSON.stringify(await page.evaluate(()=>[...document.querySelectorAll('body *')].filter(e=>e.getBoundingClientRect().right>innerWidth).slice(0,6).map(e=>({tag:e.tagName,cls:e.className,right:e.getBoundingClientRect().right})))) )
 await page.screenshot({path:`r01-${width}.png`,fullPage:true})
 assert.deepEqual(errors,[]);await page.close()
})

test('lost company-staff response stays locked across reload until exact canonical readback',async()=>{
 const page=await browser.newPage(), calls=[];let confirmed=false
 await page.route(url=>url.pathname.startsWith('/api/'),async route=>{
  calls.push(route.request().method())
  if(route.request().method()==='POST')return route.abort('failed')
  await route.fulfill({status:200,contentType:'application/json',body:JSON.stringify({success:true,data:{assignments:[],managers:{financeOfficerId:null,shipManagerId:null,operationsManagerId:null},companyStaff:confirmed?[{userId:coordinator,roleInCruise:'TOUR_COORDINATOR'}]:[],blockers:[],requirement:null,canEditManagers:true,managerEditBlockers:[]}})})
 })
 await page.goto('http://127.0.0.1:5191/tests/helpers/r01-harness.html?managers')
 await page.locator('#v3-company-staff-user').selectOption(coordinator)
 await page.getByRole('button',{name:'Thêm nhân sự',exact:true}).click()
 await page.getByRole('button',{name:'Đối chiếu kết quả đã lưu',exact:true}).waitFor()
 assert.equal(await page.locator('#v3-company-staff-user').isDisabled(),true)
 await page.reload()
 await page.getByRole('button',{name:'Đối chiếu kết quả đã lưu',exact:true}).click()
 assert.equal(await page.locator('#v3-company-staff-user').isDisabled(),true)
 confirmed=true
 await page.getByRole('button',{name:'Đối chiếu kết quả đã lưu',exact:true}).click()
 await page.getByText('Đã đối chiếu',{exact:true}).waitFor()
 assert.equal(await page.locator('#v3-company-staff-user').isDisabled(),false)
 assert.equal(calls.filter(c=>c==='POST').length,1)
 await page.close()
})
