import assert from 'node:assert/strict'
import { mkdir, writeFile } from 'node:fs/promises'
import { spawn } from 'node:child_process'
import { resolve } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
const { chromium }=await import(process.env.CASMS_PLAYWRIGHT_MODULE || 'playwright')
const root=resolve('CASMS_WebAdmin'), out=resolve(process.env.HF01_REPORT_DIR || 'reports/hf01')
await mkdir(out,{recursive:true})
const vite=spawn(process.execPath,[resolve(root,'node_modules/vite/bin/vite.js'),'--host','127.0.0.1','--port','5211','--strictPort'],{cwd:root,stdio:'ignore',windowsHide:true})
let browser
const results=[]
try {
 for(let i=0;i<80;i++){ if(await fetch('http://127.0.0.1:5211').then(r=>r.ok).catch(()=>false))break; if(i===79)throw Error('Vite unavailable'); await delay(250) }
 browser=await chromium.launch({headless:true})
 for(const [scenario,role,width] of [['ready','CRUISE_MANAGER',1366],['blocked','CRUISE_MANAGER',1366],['missing','CRUISE_MANAGER',1366],['denied','OPERATIONS_MANAGER',1366],['stale','OPERATIONS_MANAGER',1366],['retired','CRUISE_MANAGER',1366],['ready','OPERATIONS_MANAGER',390],['ship','SHIP_MANAGER',1366],['ops-detail','OPERATIONS_MANAGER',1366]]) {
  const page=await browser.newPage({viewport:{width,height:960},reducedMotion:'reduce'})
  const errors=[],writes=[];let refreshFailure=false
  page.on('pageerror',e=>errors.push(e.message))
  await page.route(url=>url.pathname.startsWith('/api/'),async route=>{
   const path=new URL(route.request().url()).pathname
   if(route.request().method()!=='GET')writes.push(path)
   const ok=data=>route.fulfill({json:{success:true,data}})
   if(path.endsWith('/supplier-workforce')) {
    if(scenario==='missing'||refreshFailure)return route.fulfill({status:503,json:{success:false,error:'Fixture source unavailable'}})
    if(scenario==='denied')return route.fulfill({status:403,json:{success:false,error:'Fixture denied'}})
    return ok({assignments:[],managers:{financeOfficerId:'finance',shipManagerId:'ship',operationsManagerId:'ops'},companyStaff:[],blockers:scenario==='blocked'?['WORKFORCE_CREW_BELOW_REQUIREMENT:required=2,actual=1']:[],requirement:null,canEditManagers:false,managerEditBlockers:[]})
   }
   const request={id:'req',cruiseId:'cruise',cruiseCode:'HF01-FIXTURE',cruiseName:'Chuyến kiểm thử HF01',departure:'2030-01-01T00:00:00Z',returning:'2030-01-02T00:00:00Z',status:scenario==='ship'?'PENDING_SHIP_REVIEW':'SHIP_REVIEWED',workflowVersion:scenario==='retired'?'V2':'V3',revision:3,requirements:[],needs:[],serviceNeeds:[],shipPlanStale:scenario==='stale'}
   if(path.endsWith('/review-details'))return ok({request,ship:{shipId:'ship',modelId:'model',name:'Tàu fixture HF01',status:'IN_SERVICE',cabins:[]},areas:[],terminalOptions:[],plannedServices:[],activities:[],staff:[],positionOptions:[],shipPlanReady:true})
   if(path.endsWith('/staffing-requests/inbox')||path.endsWith('/staffing-requests/pipeline'))return ok([request])
   if(path.endsWith('/cruise-work/inbox')||path.endsWith('/service-locations/inbox'))return ok([])
   if(path.includes('package-coverage'))return ok({cruiseId:'cruise',revision:3,requiredItems:[],optionalItems:[],summary:{requiredCount:0,plannedCount:0,missingCount:0,optionalCount:0,invalidCount:0}})
   return ok(null)
  })
  try {
   await page.goto(`http://127.0.0.1:5211/tests/helpers/hf01-harness.html?scenario=${scenario}&role=${role}`)
   if(scenario==='ship') {
    await page.getByRole('button',{name:'Xử lý',exact:true}).waitFor()
    await page.getByText('Chưa có dữ liệu đánh giá nhân lực',{exact:true}).waitFor()
   } else {
    const expected=['ready','ops-detail'].includes(scenario)?'Đáp ứng định biên theo dữ liệu máy chủ':scenario==='blocked'?'Nhân lực còn 1 điều kiện chưa đáp ứng':scenario==='retired'?'Không áp dụng đánh giá hiện hành · Hồ sơ cũ chỉ xem':scenario==='stale'?'Phương án cần cập nhật · Chưa xác minh nhân lực hiện tại':'Chưa có dữ liệu đánh giá nhân lực'
    await page.getByText(expected,{exact:true}).first().waitFor()
    const details=page.locator('details > summary').first()
    const initiallyOpen=await details.evaluate(el=>el.parentElement.open)
    await details.focus();await page.keyboard.press('Enter')
    await page.waitForFunction(initial=>document.querySelector('details')?.open !== initial,initiallyOpen)
    if(initiallyOpen){await page.keyboard.press('Enter');await page.waitForFunction(()=>document.querySelector('details')?.open === true)}
    if(['missing','denied','stale'].includes(scenario)){assert.equal(await page.locator('dt').filter({hasText:/^Quản lý vận hành chuyến$/}).locator('..').locator('dd').textContent(),'Chưa xác minh')}
    if(scenario==='blocked')await page.getByText(/Thiếu thuyền viên so với định biên đã duyệt/).waitFor()
    assert.equal(await page.getByText(/0\/0.*Đủ người/).count(),0)
    assert.equal(await page.getByText(/Quản lý nhân sự chưa hoàn tất phân công/).count(),0)
    if(scenario==='ready'&&width===1366){
     refreshFailure=true;await page.getByRole('button',{name:'Làm mới dữ liệu đối chiếu'}).click()
     await page.getByText('Phương án cần cập nhật · Chưa xác minh nhân lực hiện tại',{exact:true}).first().waitFor()
     assert.equal(await page.getByText('Đáp ứng định biên theo dữ liệu máy chủ',{exact:true}).count(),0)
    }
   }
   assert.deepEqual(errors,[]);assert.deepEqual(writes,[])
   const overflow=await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1)
   assert.equal(overflow,false,'Page horizontal overflow')
   const screenshot=`hf01-${scenario}-${role}-${width}.png`
   await page.screenshot({path:resolve(out,screenshot),fullPage:true,animations:'disabled'})
   results.push({scenario,role,width,result:'PASS',evidence:'FIXTURE_ONLY',screenshot})
   console.log(`PASS ${scenario} ${role} ${width}`)
  } catch(e){results.push({scenario,role,width,result:'FAIL',error:String(e)});await page.screenshot({path:resolve(out,`failed-${scenario}-${width}.png`),fullPage:true});throw e}
  finally{await page.close()}
 }
} finally {
 await writeFile(resolve(out,'browser-results.json'),JSON.stringify(results,null,2))
 await browser?.close();vite.kill()
}
