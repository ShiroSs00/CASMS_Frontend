import {test,expect} from '@playwright/test'

test.beforeEach(async ({page})=>{
  page.on('pageerror',error=>{console.error(error.message)})
  page.on('console',message=>{if(message.type()==='error')console.error(message.text())})
  page.on('response',response=>{if(response.status()>=400)console.error(response.status(),response.url())})
  await page.route('**/__activity_manager_fixture',route=>route.fulfill({json:{}}))
  await page.route('**/api/**',route=>new URL(route.request().url()).pathname.startsWith('/api/')
    ?route.fulfill({json:{success:true,data:[]}}):route.continue())
})

for (const view of ['time','modal']) {
  for (const width of [390,1280]) {
    test(`picker stays visible inside clipped ${view} at ${width}px and preserves cancel/confirm`,async ({page})=>{
      await page.setViewportSize({width,height:800})
      await page.goto(`/playwright/component-fixtures/activity-manager.html?view=${view}`)
      const clock=page.getByRole('button',{name:/Chọn kết thúc hoạt động/})
      await clock.click()
      const picker=page.getByRole('dialog',{name:'Chọn giờ theo định dạng 24 giờ',exact:true})
      await expect(picker).toBeVisible()
      expect(await picker.evaluate(el=>el.matches(':popover-open'))).toBe(true)
      const bounds=await picker.boundingBox()
      expect(bounds!.x).toBeGreaterThanOrEqual(0)
      expect(bounds!.x+bounds!.width).toBeLessThanOrEqual(width)
      await page.screenshot({path:test.info().outputPath('time-picker.png')})
      const minutes=picker.getByRole('listbox',{name:'Phút (00–59)'})
      await minutes.getByRole('option',{name:'45',exact:true}).click()
      await picker.getByRole('button',{name:'Xác nhận',exact:true}).click()
      await expect(page.locator('#activity-end-time')).toHaveValue('08:45')
      await clock.click()
      await picker.getByRole('listbox',{name:'Giờ (00–23)'}).getByRole('option',{name:'10',exact:true}).click()
      await picker.getByRole('button',{name:'Hủy',exact:true}).click()
      await expect(page.locator('#activity-end-time')).toHaveValue('08:45')
      await expect(clock).toBeFocused()
      await clock.click()
      await page.keyboard.press('Escape')
      await expect(picker).toHaveCount(0)
      if(view==='modal')await expect(page.getByRole('dialog',{name:'Sửa hoạt động',exact:true})).toBeVisible()
    })
  }
}

for (const scheduled of [true,false]) {
  test(`ASM has no serving schedule controls with scheduled services=${scheduled}`,async ({page})=>{
    await page.route('**/api/**',route=>{
      const url=route.request().url()
      if(!new URL(url).pathname.startsWith('/api/'))return route.continue()
      const data=url.endsWith('/program-context')?{planStatus:'DRAFT',mayConfigure:true,completionIssues:[],programIssues:[],windows:{expectedRevision:1}}
        :url.endsWith('/program-options')?{ship:{id:'ship-test'},decks:[],activityAreas:[],services:scheduled?[{id:'service-test',name:'Buffet sáng',scheduled:true,configuredOnShip:false}]:[],suppliers:[],stops:[]}:[]
      return route.fulfill({json:{success:true,data}})
    })
    await page.goto('/playwright/component-fixtures/activity-manager.html?view=program')
    await expect(page.getByRole('tab',{name:/Hoạt động/}).first()).toBeVisible()
    await expect(page.getByRole('button',{name:'+ Thêm lịch phục vụ',exact:true})).toHaveCount(0)
    await expect(page.getByRole('tab',{name:/Lịch phục vụ/})).toHaveCount(0)
  })
}

test('package benefits are information only and make no binding-resource requests',async ({page})=>{
  const calls:string[]=[]
  page.on('request',request=>calls.push(request.url()))
  await page.route('**/__activity_manager_fixture',route=>route.fulfill({json:{
    context:{cruiseId:'cruise-test',shipId:'ship-test',planStatus:'DRAFT',canConfigure:true,canCreatePrice:true,canReviewPrice:false,unifiedPackageReview:true,currency:'VND'},
    offers:[{template:{version:{id:'v1',templateId:'t1',name:'Gói trải nghiệm',versionNumber:1},benefits:[{id:'b1',inclusion:'LIMITED_INCLUDED',onboardActivityId:'a1',quantityLimit:2,usagePolicy:'LIMITED',usageUnit:'PARTICIPATION'}],resourceNames:{b1:'Biểu diễn nhạc dân tộc'}},
      offer:{id:'o1',templateVersionId:'v1',commercialRevision:1,revision:1,shipId:'ship-test',logicalCategory:'Suite',proposedCabinType:'SUITE',salesStart:'2026-12-10T00:00:00Z',salesEnd:'2026-12-17T00:00:00Z',status:'DRAFT',saleEnabled:false},
      prices:[],bindings:[],bindingNames:{},cabinMapping:{mappingId:null,cabinIds:[],revision:null,confirmedBy:null,confirmedAt:null,blockers:[]},eligibility:{blockers:[]}}],
  }}))
  await page.goto('/playwright/component-fixtures/activity-manager.html?view=packages')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  const details=page.getByRole('button',{name:'Xem chi tiết',exact:true})
  await details.click()
  const drawer=page.getByRole('dialog',{name:'Chi tiết gói · Gói trải nghiệm',exact:true})
  await expect(drawer).toBeVisible()
  const bounds=await drawer.boundingBox()
  expect(bounds!.x).toBeGreaterThan(0)
  expect(Math.abs(bounds!.x+bounds!.width-1280)).toBeLessThanOrEqual(2)
  await drawer.getByText('Quyền lợi trong gói',{exact:true}).click()
  await expect(page.getByText('Biểu diễn nhạc dân tộc',{exact:true}).last()).toBeVisible()
  await expect(page.getByRole('button',{name:/liên kết/i})).toHaveCount(0)
  await expect(page.getByRole('combobox',{name:'Lần phục vụ',exact:true})).toHaveCount(0)
  expect(calls.filter(url=>/binding-options|auto-bind|\/bindings|\/resources\?/.test(url))).toEqual([])
  await page.screenshot({path:test.info().outputPath('package-detail-drawer.png')})
  await drawer.getByRole('button',{name:'Đóng hộp thoại',exact:true}).click()
  await expect(drawer).toHaveCount(0)
  await expect(details).toBeFocused()
  await details.click()
  await expect(drawer).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(drawer).toHaveCount(0)
})
