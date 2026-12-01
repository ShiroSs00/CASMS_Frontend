import assert from 'node:assert/strict'
import test from 'node:test'
import { preferredAreaDeck } from '../src/features/ship-deck-cabin/model/area-deck-selection.ts'
import { readShipServiceAreas } from '../src/features/ship-deck-cabin/api/ship-areas-api.ts'
import { setApiAccessToken } from '../src/shared/api/index.ts'
import { setSessionAccess } from '../src/shared/auth/index.ts'

test('service task opens a deck with persisted SERVICE classification before an unassigned technical deck', () => {
  const decks=[{id:'technical'},{id:'passenger'}]
  const areas=[{id:'engine',deckId:'technical'},{id:'restaurant',deckId:'passenger'}]
  assert.equal(preferredAreaDeck(decks,areas,[{id:'engine',area_usage:'OTHER'},{id:'restaurant',area_usage:'SERVICE'}]).id,'passenger')
})
test('historical or foreign model classifications do not select a deck without a current area identity', () => {
  const decks=[{id:'current'},{id:'historical'}]
  assert.equal(preferredAreaDeck(decks,[{id:'current-area',deckId:'current'}],[{id:'old-area',area_usage:'SERVICE'}]).id,'current')
})
test('technical areas remain available and may be selected using actual classification, without a name blacklist', () => {
  const decks=[{id:'technical'},{id:'passenger'}]
  assert.equal(preferredAreaDeck(decks,[{id:'engine',deckId:'technical'}],[{id:'engine',area_usage:'SERVICE'}]).id,'technical')
  assert.equal(preferredAreaDeck([],[],[]),undefined)
})
test('area read pins the selected model at the API and rejects a foreign ship response', async t => {
  setApiAccessToken('isolated-unit-fixture')
  setSessionAccess({status:'ready',userId:'admin',roles:['ADMIN'],permissions:['SHIP_CONFIGURATION_READ'],error:''})
  t.after(()=>{setApiAccessToken(null);setSessionAccess({status:'anonymous',userId:null,roles:[],permissions:[],error:''})})
  let foreign=false
  t.mock.method(globalThis,'fetch',async url=>{
    const requested=new URL(String(url),'http://localhost')
    assert.equal(requested.searchParams.get('shipModelId'),'selected-model')
    return new Response(JSON.stringify({success:true,data:[{id:'area',shipId:foreign?'foreign':'ship',deckId:'deck',deckName:'Main deck',deckNumber:1,name:'Lounge',kind:'lounge'}]}),{status:200,headers:{'Content-Type':'application/json'}})
  })
  assert.equal((await readShipServiceAreas('ship',undefined,'selected-model'))[0].id,'area')
  foreign=true
  await assert.rejects(()=>readShipServiceAreas('ship',undefined,'selected-model'),/không hợp lệ/)
})
