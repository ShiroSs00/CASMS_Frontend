import { chromium, expect } from '@playwright/test'
import fs from 'node:fs/promises'
import path from 'node:path'
const phase = process.argv[2] ?? 'after'
const out = path.resolve('../reports/product-ux-v2')
await fs.mkdir(out, { recursive: true })
const browser = await chromium.launch({headless:true})
const sizes = [[1440,900],[1366,768],[1280,720],[1024,768],[768,1024],[430,932],[390,844],[360,800]]
const results=[]
try {
  for (const [width,height] of sizes) {
    for (const [app,url] of [['admin','http://127.0.0.1:5174/playwright/product-ux-v2/index.html'],['booking','http://127.0.0.1:5173/tests/product-ux-v2/index.html']]) {
      const page=await browser.newPage({viewport:{width,height},locale:'vi-VN',reducedMotion:'reduce'})
      const errors=[]; page.on('pageerror',e=>errors.push(e.message))
      await page.goto(url); await page.getByRole('heading',{name: app==='admin'?'Chuẩn bị chuyến Vịnh Hạ Long':'Thông tin hành khách',exact:true}).waitFor()
      await page.evaluate(()=>document.fonts.ready)
      await page.screenshot({path:`${out}/${phase}-${app}-${width}.png`,fullPage:true})
      if(app==='admin') {
        const tabs=page.getByRole('tab')
        await tabs.first().focus(); await page.keyboard.press('End')
        await expect(tabs.last()).toBeFocused()
        if(phase==='after') {
          await expect(tabs.first()).toHaveAttribute('aria-selected','true')
          await page.keyboard.press('Enter'); await expect(tabs.last()).toHaveAttribute('aria-selected','true')
          await expect(tabs.last()).toBeInViewport()
        }
        await page.keyboard.press('Home'); if(phase==='after') await page.keyboard.press('Space')
        await expect(tabs.first()).toHaveAttribute('aria-selected','true')
        await page.getByRole('searchbox').fill('da nang')
        await page.getByLabel('Cảng khởi hành',{exact:true}).selectOption('port-2')
        await expect(page.getByLabel('Cảng khởi hành',{exact:true})).toHaveValue('port-2')
        await page.getByRole('searchbox').fill('ha long')
        await expect(page.getByLabel('Cảng khởi hành',{exact:true})).toHaveValue('port-2')
      }
      const labelBound=await page.locator('label').filter({hasText:'Người liên hệ'}).evaluate(label=>label.control?.id==='existing-contact')
      const overflow=await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1)
      if(phase==='after'){expect(labelBound).toBe(true);expect(overflow).toBe(false);expect(errors).toEqual([])}
      results.push({phase,app,width,height,labelBound,overflow,errors,synthetic:true})
      await page.close()
    }
  }
} finally {await browser.close();await fs.writeFile(`${out}/${phase}-results.json`,JSON.stringify(results,null,2))}
console.log(JSON.stringify(results))
