import { chromium, expect } from '@playwright/test'
import fs from 'node:fs/promises'
const phase=process.argv[2]??'after',browser=await chromium.launch({headless:true}),rows=[]
try{for(const [width,height] of [[1440,900],[1366,768],[1280,720],[1024,768],[768,1024],[430,932],[390,844],[360,800]]){
 const page=await browser.newPage({viewport:{width,height},reducedMotion:'reduce'}),errors=[]
 page.on('pageerror',e=>errors.push(e.message))
 await page.goto('http://127.0.0.1:5174/playwright/product-ux-v2/planner.html')
 try{await page.locator('#planning-day-panel').waitFor()}catch(e){console.error(errors,await page.locator('body').innerText());throw e}
 await page.evaluate(()=>document.fonts.ready)
 const canvasY=await page.locator('#planning-day-panel').evaluate(el=>el.getBoundingClientRect().top+scrollY)
 await page.screenshot({path:`../reports/product-ux-v2/r01/${phase}-planner-schedule-${width}.png`,fullPage:true})
 const overflow=await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1)
 expect(overflow).toBe(false)
 if(phase==='after'){
  if(await page.locator('#planning-current-day').isVisible()){
   await expect(page.locator('#planning-current-day')).toBeVisible()
   await page.locator('#planning-current-day').selectOption('3')
  }else await page.getByRole('button',{name:/Ngày 3/}).first().click()
  await expect(page.locator('#planning-day-panel')).toContainText('Ngày 3')
  const title=page.locator('#planning-day-title');await title.fill('Ngày thử phục hồi')
  await page.evaluate(()=>sessionStorage.setItem('fixture:reject-save','1'))
  await page.getByRole('button',{name:'Lưu nháp',exact:true}).click()
  await expect(page.getByText('Lỗi lưu giả lập; dữ liệu đang nhập được giữ.',{exact:true})).toBeVisible()
  await expect(title).toHaveValue('Ngày thử phục hồi')
  await page.getByRole('button',{name:'Lưu nháp',exact:true}).click()
  await expect(page.getByRole('button',{name:'Lưu nháp',exact:true})).toBeDisabled()
  const saved=await page.evaluate(()=>JSON.parse(sessionStorage.getItem('fixture:planner-payload')))
  expect(saved.days[2].title).toBe('Ngày thử phục hồi')
  await page.getByRole('button',{name:'Xem toàn hành trình',exact:true}).click()
  await expect(page.getByRole('dialog')).toBeVisible()
  await page.getByRole('dialog').getByRole('button',{name:/Đóng/}).first().click()
 }
 rows.push({phase,width,height,canvasY,overflow,errors,synthetic:true})
 await page.goto('http://127.0.0.1:5174/playwright/product-ux-v2/planner.html?view=info')
 await expect(page.getByRole('heading',{name:'Tạo khung chuyến',exact:true})).toBeVisible()
 await expect(page.locator('#trip-band-SHORT')).toBeEnabled()
 await page.evaluate(()=>document.fonts.ready)
 await page.screenshot({path:`../reports/product-ux-v2/r01/${phase}-planner-info-${width}.png`,fullPage:true})
 await page.close()
}}finally{await browser.close();await fs.writeFile(`../reports/product-ux-v2/r01/${phase}-planner.json`,JSON.stringify(rows,null,2))}console.log(JSON.stringify(rows))
