import test from 'node:test'
import assert from 'node:assert/strict'
import {activityApi} from '../src/features/activities/api/activity-api.ts'
import {setApiAccessToken} from '../src/shared/api/client.ts'
import {setSessionAccess} from '../src/shared/auth/session-access.ts'

test('weather rescheduling converts local ship wall time once to the existing Instant contract',async t=>{
 setSessionAccess({status:'ready',userId:'weather-test',roles:['ACTIVITY_SERVICE_MANAGER'],permissions:['ACTIVITY_UPDATE','ACTIVITY_LIFECYCLE','ACTIVITY_READ'],error:''})
 setApiAccessToken('unit-test-token')
 let sent
 t.mock.method(globalThis,'fetch',async(url,request)=>{sent={url,body:JSON.parse(request.body)};return Response.json({success:true,data:{activityId:'activity',activityName:'Test',oldLocation:'Deck',newLocation:'Hall',newMeetingPoint:null,notifiedPassengerCount:0}})})
 await activityApi.weatherReschedule('activity',{newLocation:' Hall ',newMeetingPoint:' ',newStartTime:'2030-02-01T10:00',newEndTime:'2030-02-01T12:00',reason:' Weather '})
 // This legacy controller explicitly maps /api/onboard-operations inside the
 // configured /api servlet context; preserve that existing route contract.
 assert.equal(sent.url,'/api/api/onboard-operations/activities/activity/weather-reschedule')
 assert.equal(Date.parse(sent.body.newStartTime),Date.parse('2030-02-01T03:00:00Z'))
 assert.equal(Date.parse(sent.body.newEndTime),Date.parse('2030-02-01T05:00:00Z'))
 assert.equal(sent.body.newLocation,'Hall');assert.equal(sent.body.reason,'Weather');assert.equal(sent.body.newMeetingPoint,null)
 await activityApi.weatherReschedule('activity',{newLocation:'Hall',newStartTime:null,newEndTime:null,reason:'Weather'})
 assert.equal(sent.body.newStartTime,null);assert.equal(sent.body.newEndTime,null)
})
