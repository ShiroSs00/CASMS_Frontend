import {chromium,expect} from '@playwright/test'
import fs from 'node:fs/promises'
import path from 'node:path'
const phase=process.argv[2]??'after',origin=phase==='before'?'http://127.0.0.1:5184':'http://127.0.0.1:5174'
const out=path.resolve('../reports/product-ux-v2'),browser=await chromium.launch({headless:true}),results=[]
const serviceId='00000000-0000-4000-8000-000000000055'
try{
 for(const [width,height] of [[1440,900],[1366,768],[1280,720],[1024,768],[768,1024],[430,932],[390,844],[360,800]]){
  const page=await browser.newPage({viewport:{width,height},locale:'vi-VN',reducedMotion:'reduce'})
  let mode='normal',payload=null,reads=0;const network=[]
  await page.route('**/api/**',async route=>{
   const req=route.request(),p=new URL(req.url()).pathname
   if(!p.startsWith('/api/'))return route.continue()
   network.push({method:req.method(),path:p,synthetic:true})
   if(req.method()==='POST'){payload=req.postDataJSON();return route.fulfill({status:409,json:{success:false,message:'Synthetic save rejection'}})}
   if(p.endsWith('/servicepackage/services')){
    reads++
    if(mode==='error')return route.fulfill({status:503,json:{success:false,message:'Synthetic catalogue failure'}})
    return route.fulfill({json:{success:true,data:mode==='empty'?[]:[{id:serviceId,name:'Chăm sóc sức khỏe',code:'SPA-01',status:'ACTIVE'},{id:'00000000-0000-4000-8000-000000000056',name:'Nhà hàng',code:'FOOD-01',status:'ACTIVE'}]}})
   }
   const data=p.endsWith('/ships')||p.endsWith('/definitions')?{content:[],totalPages:0,totalElements:0,number:0}:[]
   return route.fulfill({json:{success:true,data}})
  })
  await page.goto(origin+'/playwright/product-ux-v2/index.html?supplier')
  const service=page.getByLabel('Dịch vụ trên tàu *',{exact:true})
  await expect(service).toHaveJSProperty('tagName','SELECT')
  await page.evaluate(()=>document.fonts.ready)
  await page.screenshot({path:`${out}/${phase}-supplier-${width}.png`,fullPage:true})
  if(phase==='after'){
   await page.getByRole('searchbox',{name:'Tìm trong danh mục'}).fill('spa')
   await service.selectOption(serviceId)
   await expect(service).toHaveValue(serviceId)
   await page.getByRole('searchbox',{name:'Tìm trong danh mục'}).fill('nha hang')
   await expect(service).toHaveValue(serviceId)
   await page.getByLabel('Mã offering *',{exact:true}).fill('FIXTURE-SOURCE')
   await page.getByLabel('Đơn vị tính *',{exact:true}).fill('SESSION')
   await page.getByLabel(/Đơn giá/).fill('100000')
   await page.getByRole('button',{name:'Thêm phạm vi cung ứng',exact:true}).click()
   await expect.poll(()=>payload).not.toBeNull();expect(payload.serviceId).toBe(serviceId)
   await expect(page.getByLabel('Mã offering *',{exact:true})).toHaveValue('FIXTURE-SOURCE')
   mode='error';await page.reload()
   await expect(page.getByText('Chưa tải được danh mục',{exact:true})).toBeVisible()
   await expect(page.getByLabel('Dịch vụ trên tàu *',{exact:true}).first()).toBeDisabled()
   await page.getByText('Nhập mã tham chiếu đã có',{exact:true}).click()
   await page.locator('#offering-service-manual').fill(serviceId)
   mode='normal';await page.getByRole('button',{name:'Tải lại danh mục',exact:true}).click()
   await expect(page.locator('#offering-service')).toBeEnabled();await expect(page.locator('#offering-service')).toHaveValue(serviceId)
   mode='empty';await page.reload();await expect(page.getByText('Chưa có dữ liệu để chọn',{exact:true})).toBeVisible()
  }
  const overflow=await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1);expect(overflow).toBe(false)
  results.push({phase,width,height,reads,submittedCanonicalId:payload?.serviceId,overflow,network,synthetic:true});await page.close()
 }
}finally{await browser.close();await fs.writeFile(`${out}/${phase}-supplier-results.json`,JSON.stringify(results,null,2))}
console.log(JSON.stringify(results.map(item=>{const row={...item};delete row.network;return row})))
