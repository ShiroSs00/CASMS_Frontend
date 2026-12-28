import { test, expect, type Page } from '@playwright/test'
const id='11111111-1111-4111-8111-111111111111'
async function prepare(page:Page,blockers:string[]=[]){
 const mutations:string[]=[]
 page.on('pageerror',e=>console.log('HARNESS ERROR',e.message))
 await page.route('**/api/**',route=>{
  const req=route.request(),url=new URL(req.url());if(!url.pathname.startsWith('/api/'))return route.continue()
  const path=url.pathname.replace(/^\/api/,'');let data:unknown=[]
  if(path.endsWith('/supplier-workforce/options'))data={managers:{finance:[],ship:[],operations:[]},companyStaff:[],offerings:[],teams:[],requirement:null,requirementBlockers:['WORKFORCE_REQUIREMENT_MISSING']}
  else if(path.endsWith('/supplier-workforce'))data={assignments:[],managers:{financeOfficerId:'f',shipManagerId:'s',operationsManagerId:'o'},companyStaff:[],blockers,requirement:null,readinessStage:'PREPARATION',canEditManagers:true,managerEditBlockers:[]}
  else if(path.endsWith('/staffing-requests')&&req.method()==='GET')data={scheduleRevision:7,request:null,services:[],hasOperatingBudget:true}
  else if(path.endsWith('/staffing-requests')&&req.method()==='POST'){mutations.push(path);data={id,cruiseId:id,status:'PENDING_ASM',workflowVersion:'V3',revision:0,scheduleRevision:7}}
  return route.fulfill({json:{success:true,data}})
 })
 await page.goto('/playwright/wf-s08-r01-harness.html');return mutations
}

test('missing requirement is informational during preparation and dispatch stays reachable',async({page})=>{
 const mutations=await prepare(page)
 const send=page.getByRole('button',{name:'Gửi yêu cầu chuẩn bị chuyến',exact:true})
 await expect(send).toBeEnabled()
 await expect(page.getByText(/Có thể gửi yêu cầu chuẩn bị khi đạt điều kiện/)).toBeVisible()
 await page.screenshot({path:test.info().outputPath('preparation-without-effective-requirement.png'),fullPage:true,animations:'disabled'})
 await send.click();await expect(page.getByText(/Đã gửi yêu cầu chuẩn bị chuyến\. Trạng thái hiện tại/)).toBeVisible()
 expect(mutations).toHaveLength(1)
})

test('ambiguous requirement remains a preparation blocker',async({page})=>{
 await prepare(page,['WORKFORCE_REQUIREMENT_AMBIGUOUS'])
 await expect(page.getByRole('button',{name:'Gửi yêu cầu chuẩn bị chuyến',exact:true})).toBeDisabled()
 await expect(page.getByText('Các điều kiện cần hoàn thiện trước khi gửi yêu cầu chuẩn bị')).toBeVisible()
})
