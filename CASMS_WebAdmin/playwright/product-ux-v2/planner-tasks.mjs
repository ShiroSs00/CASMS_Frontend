import {chromium,expect} from '@playwright/test'
import fs from 'node:fs/promises'
const browser=await chromium.launch({headless:true}),results=[]
try{for(const width of [1440,390]){
 const page=await browser.newPage({viewport:{width,height:width===390?844:900}})
 await page.goto('http://127.0.0.1:5174/playwright/product-ux-v2/planner.html?view=list')
 await page.getByRole('link',{name:'Hải trình kiểm chứng Planner',exact:true}).click()
 await expect(page.locator('#planning-day-panel')).toBeVisible()
 const port=page.locator('#planning-departure-port');await expect(port).toBeEnabled()
 const portId=await port.locator('option').nth(1).getAttribute('value');expect(portId).toBeTruthy()
 await port.selectOption(portId)
 await page.getByRole('button',{name:'Lưu nháp',exact:true}).click()
 await expect(page.getByRole('button',{name:'Lưu nháp',exact:true})).toBeDisabled()
 const saved=await page.evaluate(()=>JSON.parse(sessionStorage.getItem('fixture:planner-payload')))
 expect(saved.days[0].departurePortId).toBe(portId)
 expect(saved.days[0].plannedDepartureTime).toBe('08:00:30.5')
 await page.getByText('Tùy chọn khung chuyến',{exact:true}).click()
 await page.getByRole('link',{name:'Thông tin khung chuyến',exact:true}).click()
 await expect(page.locator('#trip-name')).toHaveValue('Hải trình kiểm chứng Planner')
 const time=page.locator('#trip-earliestDeparture');await expect(time).toHaveValue('08:00')
 await time.fill('08:15');await time.press('Tab')
 await page.locator('#trip-description').fill('Kiểm tra giữ giây và phần lẻ khi sửa trường khác')
 await page.getByRole('button',{name:'Lưu và lập lịch trình',exact:true}).click()
 try{await expect.poll(()=>page.evaluate(()=>sessionStorage.getItem('fixture:info-payload'))).not.toBeNull()}catch(error){console.error(await page.locator('#trip-info').innerText());throw error}
 const info=await page.evaluate(()=>JSON.parse(sessionStorage.getItem('fixture:info-payload')))
 expect(info.earliestDeparture).toBe('08:15')
 results.push({width,synthetic:true,locateTrip:true,selectPortId:portId,savedPort:true,unchangedDayPrecision:saved.days[0].plannedDepartureTime,editedDepartureWindow:info.earliestDeparture});await page.close()
}}finally{await browser.close();await fs.writeFile('../reports/product-ux-v2/r01/planner-tasks.json',JSON.stringify(results,null,2))}
console.log(JSON.stringify(results))
