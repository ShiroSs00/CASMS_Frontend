import { chromium, expect } from '@playwright/test'
import fs from 'node:fs/promises'
const phase=process.argv[2]??'after',browser=await chromium.launch({headless:true}),rows=[]
const assignment=(id,amount)=>({assignmentId:id,teamId:id,teamName:`Đội đã phân công ${id}`,teamCode:id,teamRevisionSnapshot:1,supplierId:'supplier',offeringId:null,duty:'SHIP_CREW',memberIds:[],status:'CONFIRMED',headcountSnapshot:2,billableDaysSnapshot:1,pricingUnit:'TRIP',quantity:1,unitCostVnd:amount,totalCostVnd:amount,currency:'VND'})
const team=(id,ready)=>({teamId:id,teamCode:id,teamName:ready?'Đội phù hợp':'Đội không đủ điều kiện',teamType:'SHIP_CREW',revision:3,supplierId:'supplier',supplierName:'Đối tác fixture',offeringId:null,pricingUnit:'TRIP',unitCostVnd:'200000',currency:'VND',costComponent:'ALL_IN',status:'ACTIVE',plannedHeadcount:2,actualRosterCount:2,roleCounts:{SHIP_CREW:2},minPassengers:0,maxPassengers:100,maxCabins:null,minTripDays:1,maxTripDays:5,trafficScope:'DOMESTIC',billableDays:1,billableQuantity:1,estimatedTotalCostVnd:'200000',members:[],selectable:ready,blockers:ready?[]:['WORKFORCE_TEAM_NOT_ACTIVE'],planningReady:ready,operationalReady:ready,dataOrigin:'OPERATIONAL',planningBlockers:[],operationalBlockers:[]})
try{for(const [width,height] of [[1440,900],[1366,768],[1280,720],[1024,768],[768,1024],[430,932],[390,844],[360,800]]){
 const page=await browser.newPage({viewport:{width,height},reducedMotion:'reduce'}),network=[];let mode='partial'
 await page.route('**/api/**',route=>{
  const req=route.request(),p=new URL(req.url()).pathname;if(!p.startsWith('/api/'))return route.continue()
  network.push({method:req.method(),path:p});expect(req.method()).toBe('GET')
  const data=p.endsWith('/options')?{managers:{finance:[],ship:[],operations:[]},companyStaff:[],offerings:[],teams:[team('ready',true),team('invalid',false)],requirement:null,requirementBlockers:[]}:{assignments:[assignment('A','100000'),assignment('B',mode==='partial'?null:mode==='zero'?'0':null)],managers:{financeOfficerId:null,shipManagerId:null,operationsManagerId:null},companyStaff:[],blockers:[],requirement:null,canEditManagers:true,managerEditBlockers:[]}
  return route.fulfill({json:{success:true,data}})
 })
 await page.goto('http://127.0.0.1:5174/playwright/product-ux-v2/crm.html')
 await expect(page.getByRole('table',{name:'Tổng hợp chi phí nhân lực xác nhận',exact:true})).toBeVisible()
 await expect(page.getByText('Đội không đủ điều kiện',{exact:true})).toHaveCount(0)
 await expect(page.getByText('Đội phù hợp',{exact:true})).toBeVisible()
 await page.evaluate(()=>document.fonts.ready)
 await page.screenshot({path:`../reports/product-ux-v2/r01/${phase}-crm-workforce-${width}.png`,fullPage:true})
 if(phase==='after'){
  await expect(page.getByText('Chưa đủ dữ liệu để xác định tổng chi phí nhân lực',{exact:true})).toBeVisible()
  await expect(page.getByText('Chi phí có thành tiền xác nhận (1/2 phân công)',{exact:true})).toBeVisible()
  mode='zero';await page.reload()
  await expect(page.getByText('Tổng chi phí nhân lực thuê ngoài đã xác nhận (2 phân công)',{exact:true})).toBeVisible()
  await expect(page.getByText('Chưa đủ dữ liệu để xác định tổng chi phí nhân lực',{exact:true})).toHaveCount(0)
 }
 const overflow=await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1);expect(overflow).toBe(false)
 rows.push({phase,width,height,overflow,network,synthetic:true});await page.close()
}}finally{await browser.close();await fs.writeFile(`../reports/product-ux-v2/r01/${phase}-crm.json`,JSON.stringify(rows,null,2))}console.log(JSON.stringify(rows))
