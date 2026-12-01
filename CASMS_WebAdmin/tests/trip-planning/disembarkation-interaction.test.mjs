import assert from 'node:assert/strict'
import test from 'node:test'
import {disembarkationDayChoices,withKnownDisembarkationDay,disembarkationErrors,disembarkationEndLabel,finalPortTourBlocker} from '../../src/features/trip-planning/model/disembarkation.ts'
import {portCallDepartureDays} from '../../src/features/trip-planning/model/port-rules.ts'
import {contentRequest} from '../../src/features/trip-planning/api/mappers.ts'

const terminal=(day=2)=>({clientKey:'terminal',portId:'port',stopOrder:1,isDisembarkation:true,isEmbarkation:false,arrivalDayNumber:day,departureDayNumber:day,plannedArrivalTime:'08:00',plannedDepartureTime:'16:00',callType:'NORMAL',arrivalMethod:'BERTH',allAboardDayNumber:null,allAboardTime:null,disembarkationDayNumber:null,disembarkationStartTime:'10:00',disembarkationMinutes:60})
for(const total of [1,2,7])test(`sole disembarkation day in ${total}-day itinerary is derived and included in real API mapping`,()=>{
 const stop=withKnownDisembarkationDay(terminal(total),total)
 assert.equal(stop.disembarkationDayNumber,total);assert.deepEqual(disembarkationErrors(stop),{})
 const api=contentRequest({revision:1,entries:[]},{days:[],stops:[stop],entries:[]})
 assert.equal(api.stops[0].disembarkationDayNumber,total)
})
test('multiple permitted days retain explicit choice and do not invent one across midnight',()=>{
 const stop={...terminal(),arrivalDayNumber:1,plannedArrivalTime:'23:00',plannedDepartureTime:'03:00'}
 assert.equal(withKnownDisembarkationDay(stop,2),stop)
 const chosen={...stop,disembarkationDayNumber:2,disembarkationStartTime:'01:00'}
 assert.equal(withKnownDisembarkationDay(chosen,2),chosen);assert.deepEqual(disembarkationErrors(chosen),{})
 assert.equal(disembarkationEndLabel(chosen),'Ngày 2 02:00')
})
test('explicit invalid day and non-terminal source are preserved for recovery rather than silently repaired',()=>{
 const explicit={...terminal(),disembarkationDayNumber:3}
 assert.equal(withKnownDisembarkationDay(explicit,2),explicit);assert.ok(Object.keys(disembarkationErrors(explicit)).length)
 const intermediate={...terminal(),isDisembarkation:false}
 assert.equal(withKnownDisembarkationDay(intermediate,2),intermediate)
})
test('119/120-minute rule does not waive valid disembarkation, duration or end-of-trip boundaries',()=>{
 const stop=withKnownDisembarkationDay(terminal(),2)
 assert.equal(finalPortTourBlocker({...stop,disembarkationStartTime:'09:59'}),'Không đủ 2 giờ trước khi trả khách.')
 assert.equal(finalPortTourBlocker(stop),'')
 assert.ok(disembarkationErrors({...stop,disembarkationStartTime:'07:59'}).disembarkationStartTime)
 assert.ok(disembarkationErrors({...stop,disembarkationStartTime:'07:59',disembarkationMinutes:null}).disembarkationStartTime)
 assert.ok(disembarkationErrors({...stop,disembarkationStartTime:'15:45',disembarkationMinutes:30}).disembarkationMinutes)
 assert.ok(finalPortTourBlocker({...stop,disembarkationMinutes:0}))
})

test('cross-day clocks derive the sole valid day without equating arrival and disembarkation',()=>{
 const stop={...terminal(),arrivalDayNumber:1,plannedArrivalTime:'23:00',plannedDepartureTime:'03:00',disembarkationStartTime:'01:00'}
 assert.deepEqual(disembarkationDayChoices(stop,2),[2])
 const derived=withKnownDisembarkationDay(stop,2)
 assert.equal(derived.disembarkationDayNumber,2)
 assert.equal(derived.plannedArrivalTime,'23:00')
 assert.equal(finalPortTourBlocker(derived),'')
 assert.equal(disembarkationEndLabel(derived),'Ngày 2 02:00')
 const spanning={...terminal(3),arrivalDayNumber:1,plannedArrivalTime:'08:00',disembarkationStartTime:'10:00'}
 assert.deepEqual(disembarkationDayChoices(spanning,3),[1,2,3])
 assert.equal(withKnownDisembarkationDay(spanning,3),spanning)
})

test('computed end remains visible outside the allowed window and tours remain blocked',()=>{
 const stop={...terminal(),disembarkationDayNumber:2,disembarkationStartTime:'15:45',disembarkationMinutes:30}
 assert.equal(disembarkationEndLabel(stop),'Ngày 2 16:15')
 assert.ok(disembarkationErrors(stop).disembarkationMinutes)
 assert.ok(finalPortTourBlocker(stop))
 assert.ok(finalPortTourBlocker({...stop,plannedDepartureTime:null}))
 assert.ok(disembarkationErrors({...stop,disembarkationStartTime:'16:00',disembarkationMinutes:null}).disembarkationStartTime)
 assert.deepEqual(disembarkationDayChoices({...stop,disembarkationDayNumber:null},2),[])
})

test('port-call date choices reuse normal, night and overnight timing constraints',()=>{
 const stop={...terminal(),isDisembarkation:false,arrivalDayNumber:1,departureDayNumber:1}
 assert.deepEqual(portCallDepartureDays(stop,7),[1])
 assert.deepEqual(portCallDepartureDays({...stop,callType:'LATE_NIGHT',plannedArrivalTime:'18:00',plannedDepartureTime:'01:00'},2),[2])
 assert.deepEqual(portCallDepartureDays({...stop,callType:'LATE_NIGHT',plannedArrivalTime:'01:00',plannedDepartureTime:'04:00'},2),[1])
 assert.deepEqual(portCallDepartureDays({...stop,callType:'OVERNIGHT'},2),[2])
 assert.deepEqual(portCallDepartureDays({...stop,callType:'OVERNIGHT'},4),[2,3,4])
 assert.deepEqual(portCallDepartureDays({...stop,plannedArrivalTime:'16:00',plannedDepartureTime:'08:00'},2),[])
 assert.deepEqual(portCallDepartureDays(terminal(),2),[2])
})
