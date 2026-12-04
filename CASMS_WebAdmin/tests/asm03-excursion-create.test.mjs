import test from 'node:test'
import assert from 'node:assert/strict'
import { programCreationBlocker, validateExcursionInput } from '../src/features/cruises/model/excursion-create.ts'
const stop={id:'stop',arrivalTime:'2030-02-01T08:00:00Z',departureTime:'2030-02-01T18:00:00Z',allAboardTime:'2030-02-01T17:00:00Z',tenderTransferMinutes:30}
const destinations=[{id:'visit',name:'Planned visit',cruiseStopId:'stop'}]
const input={cruiseStopId:'stop',destinationId:'visit',supplierId:'supplier',startTime:'2030-02-01T09:00:00Z',plannedReturnTime:'2030-02-01T12:00:00Z',minimumParticipants:2,maximumCapacity:20,requiredStaffCount:2,price:'100000',currencyCode:'VND'}
const check=(patch={},stops=[stop])=>validateExcursionInput({...input,...patch},stops,destinations,[{id:'supplier'}])
test('CUSTOM and FIXED excursion creation share the existing scoped backend policy',()=>{
 for(const mode of ['CUSTOM','FIXED']) assert.equal(programCreationBlocker('excursions',mode,true,true),null)
})
test('missing mode and frozen/unauthorized workspace explain their blocker',()=>{
 assert.match(programCreationBlocker('excursions',undefined,true,true),/loại hành trình/)
 assert.match(programCreationBlocker('excursions','CUSTOM',false,true),/chỉ cho phép xem/)
})
test('valid explicit DTO including free price passes',()=>{
 assert.equal(check(),null);assert.equal(check({price:'0'}),null)
})
for(const [name,patch] of Object.entries({
 'foreign call':{cruiseStopId:'other'},'foreign destination':{destinationId:'other'},'ineligible supplier':{supplierId:'other'},
 'return before start':{plannedReturnTime:'2030-02-01T08:00:00Z'},'return at deadline':{plannedReturnTime:'2030-02-01T17:00:00Z'},
 'tender transfer':{startTime:'2030-02-01T08:00:00Z'},'minimum exceeds capacity':{minimumParticipants:21},
 'decimal staff':{requiredStaffCount:1.5},'negative price':{price:'-1'},'price precision':{price:'1.12345'},'unsupported currency':{currencyCode:'EUR'},
})) test(`reject ${name} before API`,()=>assert.equal(typeof check(patch),'string'))
test('destination from another call is rejected after call selection changes',()=>{
 assert.match(validateExcursionInput({...input,cruiseStopId:'other'},[{...stop,id:'other'}],destinations,[{id:'supplier'}]),/điểm tham quan/)
})
test('final port requires valid disembarkation and respects that deadline',()=>{
 assert.match(check({},[{...stop,finalPort:true}]),/kế hoạch trả khách/)
 assert.match(check({},[{...stop,finalPort:true,disembarkationStartTime:'2030-02-01T11:00:00Z'}]),/trả khách/)
 assert.equal(check({},[{...stop,finalPort:true,disembarkationStartTime:'2030-02-01T12:00:00Z'}]),null)
})
