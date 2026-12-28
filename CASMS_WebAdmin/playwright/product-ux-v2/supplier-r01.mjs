import {chromium,expect} from '@playwright/test'
import fs from 'node:fs/promises'
const browser=await chromium.launch({headless:true}),results=[]
const canonical='00000000-0000-4000-8000-000000000055',other='00000000-0000-4000-8000-000000000056'
try{for(const [kind,field,label] of [['SERVICE','serviceId','Dịch vụ trên tàu *'],['ACTIVITY','activityId','Hoạt động trên tàu *'],['EXCURSION','excursionId','Tour trên bờ *']]){
 for(const [width,height] of [[1440,900],[1366,768],[1280,720],[1024,768],[768,1024],[430,932],[390,844],[360,800]]){
  const page=await browser.newPage({viewport:{width,height},reducedMotion:'reduce'});let mode='normal',payload=null;const network=[]
  await page.route('**/api/**',async route=>{
   const req=route.request(),p=new URL(req.url()).pathname;if(!p.startsWith('/api/'))return route.continue()
   network.push({method:req.method(),path:p})
   if(req.method()==='POST'){payload=req.postDataJSON();return route.fulfill({status:409,json:{success:false,message:'Lỗi lưu giả lập'}})}
   if(p.endsWith('/reference-options'))return route.fulfill({json:{success:true,data:{units:['SESSION','TRIP'],crewPositions:[],housekeepingPositions:[]}}})
   const catalogue=p.endsWith('/servicepackage/services')||p.endsWith('/activities/catalog')||p.endsWith('/shore-excursions/definitions')
   if(catalogue){
    if(mode==='error')return route.fulfill({status:503,json:{success:false,message:'Lỗi danh mục giả lập'}})
    const rows=mode==='empty'?[]:[{id:canonical,name:'Chăm sóc sức khỏe',code:'SPA-01',status:'ACTIVE',definitionId:canonical,excursionName:'Chăm sóc sức khỏe',excursionCode:'SPA-01'},{id:other,name:'Nhà hàng',code:'FOOD-01',status:'ACTIVE',definitionId:other,excursionName:'Nhà hàng',excursionCode:'FOOD-01'}]
    return route.fulfill({json:{success:true,data:p.endsWith('/definitions')?{content:rows,totalPages:1,totalElements:rows.length}:rows}})
   }
   return route.fulfill({json:{success:true,data:p.endsWith('/ships')?{content:[],totalPages:0,totalElements:0}:[]}})
  })
  const open=async()=>{await page.goto('http://127.0.0.1:5174/playwright/product-ux-v2/index.html?supplier');await page.locator(`input[name="offering-source-kind"][value="${kind}"]`).check()}
  await open()
  const select=page.getByRole('combobox',{name:label,exact:true}),search=page.getByRole('searchbox',{name:'Tìm trong danh mục',exact:true})
  await expect(select).toBeEnabled();await search.fill('spa');await select.selectOption(canonical)
  await search.fill('nha hang');await expect(select).toHaveValue(canonical)
  await page.locator('#offering-code').fill('FIXTURE-'+kind)
  await page.locator('#offering-unit').selectOption('SESSION');await page.locator('#offering-cost').fill('100000')
  await page.getByRole('button',{name:'Thêm phạm vi cung ứng',exact:true}).click()
  await expect.poll(()=>payload).not.toBeNull();expect(payload[field]).toBe(canonical)
  for(const key of ['serviceId','activityId','excursionId'].filter(key=>key!==field))expect(payload[key]).toBeUndefined()
  await expect(page.locator('#offering-code')).toHaveValue('FIXTURE-'+kind)
  await page.evaluate(()=>document.fonts.ready)
  await page.screenshot({path:`../reports/product-ux-v2/r01/after-supplier-${kind}-${width}.png`,fullPage:true})
  mode='error';await open();await expect(page.getByText('Chưa tải được danh mục',{exact:true})).toBeVisible();await expect(select).toBeDisabled()
  mode='normal';await page.getByRole('button',{name:'Tải lại danh mục',exact:true}).click();await expect(select).toBeEnabled()
  mode='empty';await open();await expect(page.getByText('Chưa có dữ liệu để chọn',{exact:true})).toBeVisible()
  const overflow=await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1);expect(overflow).toBe(false)
  results.push({kind,width,height,payload,overflow,network,synthetic:true,saveRejectedDraftRetained:true,catalogueRetry:true});await page.close()
 }
}}finally{await browser.close();await fs.writeFile('../reports/product-ux-v2/r01/supplier.json',JSON.stringify(results,null,2))}
console.log(JSON.stringify(results.map(item=>{const result={...item};delete result.network;return result})))
