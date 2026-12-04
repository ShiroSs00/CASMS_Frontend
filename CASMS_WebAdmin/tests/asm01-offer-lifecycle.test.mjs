import assert from 'node:assert/strict'
import test from 'node:test'
import {appliedTemplateOffer, confirmedOfferMutation} from '../src/domain/cruise-package/offer-lifecycle.ts'
import {cruisePackageApi} from '../src/domain/cruise-package/api.ts'
import {businessErrorMessage} from '../src/shared/api/business-errors.ts'
import {setApiAccessToken} from '../src/shared/api/index.ts'
import {setSessionAccess, apiPermissionRequirement, hasPermissions} from '../src/shared/auth/index.ts'

const offer=(id,templateId,versionId='v1',status='DRAFT')=>({offer:{id,templateVersionId:versionId,status,proposedCabinType:'INTERIOR'},template:{version:{templateId}}})
test('T02/T03/T05: stable identity blocks all versions, not another template in the same cabin',()=>{
  const rows=[offer('o1','template-a')]
  assert.equal(appliedTemplateOffer(rows,'template-a').offer.id,'o1')
  assert.equal(appliedTemplateOffer(rows,'template-b'),undefined)
  assert.equal(appliedTemplateOffer([offer('o1','template-a','v2')],'template-a').offer.id,'o1')
})
test('T06/T12: another cruise list and retired history do not block application',()=>{
  assert.equal(appliedTemplateOffer([],'template-a'),undefined)
  assert.equal(appliedTemplateOffer([offer('history','template-a','v1','RETIRED')],'template-a'),undefined)
})
test('readback confirms the intended offer/version, not any successful response',()=>{
  const rows=[offer('o1','template-a','v2')]
  assert.equal(confirmedOfferMutation(rows,{kind:'upgrade',offerId:'o1',templateVersionId:'v2'}),true)
  assert.equal(confirmedOfferMutation(rows,{kind:'upgrade',offerId:'o1',templateVersionId:'v3'}),false)
  assert.equal(confirmedOfferMutation(rows,{kind:'remove',offerId:'o1'}),false)
  assert.equal(confirmedOfferMutation(rows,{kind:'remove',offerId:'old'}),true)
})
test('T08/T09/T11: reviewed business conflicts keep domain-specific messages',()=>{
  assert.equal(businessErrorMessage('FARE_TEMPLATE_ALREADY_APPLIED','SQL'), 'Gói này đã có trong chuyến. Bạn có thể chỉnh sửa gói hiện có thay vì thêm lại.')
  assert.match(businessErrorMessage('FARE_OFFER_IN_USE','SQL'),/đặt chỗ hoặc hồ sơ chuyến/)
  assert.match(businessErrorMessage('STALE_REVISION','SQL'),/đối chiếu bản mới/)
})
test('T07: removal reuses DELETE/query revision and existing ASM authority only',async()=>{
  const path='/cruise/cruise-a/cruise-package-offers/offer-a'
  const requirement=apiPermissionRequirement(path,'DELETE')
  assert.ok(requirement)
  assert.equal(hasPermissions({status:'ready',roles:['CRUISE_MANAGER'],permissions:['TOUR_PACKAGE_MANAGE']},requirement),false)
  setSessionAccess({status:'ready',userId:'asm-test',roles:['ACTIVITY_SERVICE_MANAGER'],permissions:['TOUR_PACKAGE_MANAGE'],error:''})
  setApiAccessToken('synthetic-test-only')
  const original=globalThis.fetch
  globalThis.fetch=async(url,init)=>{
    assert.equal(init.method,'DELETE')
    assert.equal(init.body,undefined)
    assert.match(String(url),/offer-a\?expectedRevision=7$/)
    return new Response(JSON.stringify({success:true,data:null}),{status:200,headers:{'Content-Type':'application/json'}})
  }
  try{await cruisePackageApi.removeOffer('cruise-a','offer-a',7)}finally{globalThis.fetch=original}
})
