import test from 'node:test'
import assert from 'node:assert/strict'
import {confirmedProposalIds,proposalErrorField,applyDraftRowErrors,updateDraftNote,updateDraftDeck,validateCheckedDrafts,removeConfirmedSavedDrafts} from '../src/features/cruises/model/service-location-selection.ts'
const draft={id:'service',name:'Service',type:'FOOD',capacity:null,requiredStaff:null,createdAt:null,deckId:'deck',note:'Near reception',checked:true,rowStatus:'idle',rowError:null}
const request={serviceId:'service',status:'PENDING',proposedDeckId:'deck',note:'Near reception'}
test('only identical active proposals remove drafts',()=>{
 for(const status of ['PENDING','CONFIRMED'])assert.equal(confirmedProposalIds([draft],[{...request,status}]).size,1)
 assert.equal(removeConfirmedSavedDrafts([draft],confirmedProposalIds([draft],[request])).length,0)
})
for(const [name,patch] of Object.entries({differentNote:{note:'Other requirement'},differentDeck:{proposedDeckId:'other'},withdrawn:{status:'WITHDRAWN'},returned:{status:'RETURNED'},unknown:{status:'UNKNOWN'},missingDeckEvidence:{proposedDeckId:undefined}})){
 test(`retain draft when readback has ${name}`,()=>{
  const saved=confirmedProposalIds([draft],[{...request,...patch}])
  assert.equal(saved.size,0);assert.deepEqual(removeConfirmedSavedDrafts([draft],saved),[draft])
 })
}
test('optional deck and trimmed note match when authoritative payload explicitly returns null',()=>{
 assert.equal(confirmedProposalIds([{...draft,deckId:'',note:' Near reception '}],[{...request,proposedDeckId:null}]).size,1)
})
test('service errors remain service errors when note/deck is edited',()=>{
 const rows=applyDraftRowErrors([draft],new Map([['service','Service inactive']]),new Map([['service','SERVICE_INACTIVE_OR_INVALID']]))
 const edited=updateDraftDeck(updateDraftNote(rows,'service','A valid new note'),'service','deck')
 assert.equal(edited[0].rowError,'Service inactive')
 assert.equal(validateCheckedDrafts(edited,new Set(['deck']),new Set()).valid.length,0)
 assert.equal(proposalErrorField(edited[0].rowErrorCode),'row')
})
test('editing a note clears its own error; editing deck does not clear the note error',()=>{
 const rows=applyDraftRowErrors([draft],new Map([['service','Note required']]),new Map([['service','SERVICE_LOCATION_NOTE_REQUIRED']]))
 assert.equal(updateDraftDeck(rows,'service','other')[0].rowStatus,'error')
 assert.equal(updateDraftNote(rows,'service','Valid note')[0].rowError,null)
 assert.equal(proposalErrorField('DECK_NOT_ON_CRUISE_SHIP'),'deck')
})
