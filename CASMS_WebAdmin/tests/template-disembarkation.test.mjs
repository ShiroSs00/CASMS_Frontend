import test from 'node:test'
import assert from 'node:assert/strict'
import { finalPortTourBlocker, disembarkationErrors, disembarkationEndLabel } from '../src/features/trip-planning/model/disembarkation.ts'
import { contentRequest } from '../src/features/trip-planning/api/mappers.ts'
import { operatingBudgetInput, formatOperatingBudget } from '../src/features/cruises/api/preparation-api.ts'
const terminal=(minutes=120)=>({clientKey:'last',isDisembarkation:true,arrivalDayNumber:2,plannedArrivalTime:'08:00',departureDayNumber:2,plannedDepartureTime:'14:00',disembarkationDayNumber:2,disembarkationStartTime:`${String(8+Math.floor(minutes/60)).padStart(2,'0')}:${String(minutes%60).padStart(2,'0')}`,disembarkationMinutes:30})
test('119 minutes blocks, 120 and 121 permit further tour validation',()=>{
 assert.match(finalPortTourBlocker(terminal(119)),/2 giờ/)
 assert.equal(finalPortTourBlocker(terminal(120)),'')
 assert.equal(finalPortTourBlocker(terminal(121)),'')
})
test('legacy missing plan remains missing',()=>{
 const stop={...terminal(),disembarkationStartTime:null}
 assert.match(finalPortTourBlocker(stop),/giờ trả khách/)
 assert.equal(disembarkationEndLabel(stop),'Chưa có giờ hợp lệ')
})
test('overnight end and invalid duration',()=>{
 const stop={...terminal(),plannedArrivalTime:'23:00',departureDayNumber:3,plannedDepartureTime:'03:00',disembarkationDayNumber:3,disembarkationStartTime:'01:00'}
 assert.equal(finalPortTourBlocker(stop),'')
 assert.equal(disembarkationEndLabel(stop),'Ngày 3 01:30')
 assert.ok(disembarkationErrors({...stop,disembarkationMinutes:0}).disembarkationMinutes)
 assert.ok(disembarkationErrors({...stop,disembarkationMinutes:121}).disembarkationMinutes)
})
test('aggregate payload retains relative plan with seconds',()=>{
 const stops=contentRequest({revision:9,entries:[]},{days:[],stops:[terminal()],entries:[]}).stops
 assert.equal(stops[0].disembarkationStartTime,'10:00:00')
 assert.equal(stops[0].disembarkationMinutes,30)
 assert.equal(stops[0].disembarkationDayNumber,2)
})
test('budget serialization preserves positive 18 digit VND exactly',()=>{
 assert.equal(operatingBudgetInput('999.999.999.999.999.999'),'999999999999999999')
 assert.equal(formatOperatingBudget('999999999999999999'),'999.999.999.999.999.999 VND')
 for(const value of ['0','-1','1.2','1000000000000000000'])assert.equal(operatingBudgetInput(value),null)
})

test('service selection survives paging and search without duplicates and new selection comes first',async()=>{
 const {addProposalSelection}=await import('../src/features/cruises/model/service-location-selection.ts')
 const a={id:'first',name:'A'}, b={id:'second',name:'B'}
 let selected=addProposalSelection([],a)
 selected[0].note='Nhu cầu đã nhập';selected[0].deckId='deck-a'
 selected=addProposalSelection(selected,b)
 assert.deepEqual(selected.map(row=>row.id),['second','first'])
 assert.equal(selected[1].note,'Nhu cầu đã nhập')
 assert.equal(addProposalSelection(selected,a),selected)
})

test('actual final-port tour blocks missing plan and uses start of disembarkation, not trip end',async()=>{
 const {excursionFinalPortBlocker,excursionWindow}=await import('../src/features/shore-excursions/api/excursion-context-api.ts')
 const stop={isDisembarkation:true,plannedArrival:'2030-01-01T08:00:00Z',plannedDeparture:'2030-01-01T16:00:00Z'}
 assert.match(excursionFinalPortBlocker(stop),/giờ trả khách/)
 assert.match(excursionFinalPortBlocker({...stop,disembarkationStartsAt:'2030-01-01T09:59:00Z'}),/2 giờ/)
 const valid={...stop,disembarkationStartsAt:'2030-01-01T10:00:00Z'}
 assert.equal(excursionFinalPortBlocker(valid),'')
 assert.equal(excursionWindow(valid).returnDeadline,Date.parse(valid.disembarkationStartsAt))
})

test('submitted plan renders exact 18-digit operating budget',async()=>{
 const React=await import('react'),{renderToStaticMarkup}=await import('react-dom/server')
 const {PlanSnapshot}=await import('../src/features/cruises/components/PlanSnapshot.tsx')
 const html=renderToStaticMarkup(React.createElement(PlanSnapshot,{snapshot:{cruise:{operating_budget_vnd:'999999999999999999'}},includePricing:false}))
 assert.match(html,/999\.999\.999\.999\.999\.999 VND/)
})
