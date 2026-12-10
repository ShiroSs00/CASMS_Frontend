import {chromium,expect} from '@playwright/test'
import fs from 'node:fs/promises'
import path from 'node:path'
const gallery=path.resolve('../reports/product-ux-v2/PRODUCT_UX_VISUAL_REVIEW.html'),source=await fs.readFile(gallery,'utf8'),missing=[]
const references=[...new Set([...source.matchAll(/(?:href|src)="([^":#]+)"/g)].map(match=>match[1]))]
for(const reference of references)try{await fs.access(path.resolve(path.dirname(gallery),reference))}catch{missing.push(reference)}
expect(missing).toEqual([])
const browser=await chromium.launch({headless:true})
try{
 const page=await browser.newPage({viewport:{width:1440,height:900}}),url='http://127.0.0.1:5186/gallery.html'
 const response=await page.goto(url);expect(response.status()).toBe(200)
 await expect(page.getByRole('heading',{name:'CASMS Product UX Visual Review',exact:true})).toBeVisible()
 const detail=page.locator('details').filter({has:page.locator('summary').getByText('Departure creation · 390px',{exact:true})})
 await detail.locator('summary').click()
 await expect(detail.locator('img')).toHaveCount(2)
 await expect.poll(()=>detail.locator('img').evaluateAll(images=>images.every(image=>image.complete&&image.naturalWidth>0))).toBe(true)
 await page.screenshot({path:'../reports/product-ux-v2/r01/gallery-http.png',fullPage:false})
 await fs.writeFile('../reports/product-ux-v2/r01/gallery.json',JSON.stringify({references:references.length,missing,url,status:response.status(),departurePairLoaded:true,scope:'Exact referenced artifacts served on loopback HTTP; no file URL automation or public exposure'},null,2))
 console.log(JSON.stringify({references:references.length,missing,status:response.status(),departurePairLoaded:true}))
}finally{await browser.close()}
