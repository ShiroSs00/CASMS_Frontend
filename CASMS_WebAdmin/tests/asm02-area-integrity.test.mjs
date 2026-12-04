import test from 'node:test'
import assert from 'node:assert/strict'
import { effectiveActivityAreas, programModelBlocker } from '../src/features/cruises/model/program-options.ts'

const venue = {
  ship: { id: 'ship', modelId: 'model', modelStatus: 'READY' },
  decks: [{ id: 'deck', shipId: 'ship' }, { id: 'foreign-deck', shipId: 'other' }],
}
const area = { id: 'area', deckId: 'deck', modelId: 'model', modelStatus: 'READY', usage: 'ACTIVITY_SPACE' }
test('compatibility uses classification, model and owning deck, never display names', () => {
  assert.deepEqual(effectiveActivityAreas({ ...venue, activityAreas: [
    { ...area, name: 'Crew Washrooms' },
    { ...area, id: 'service', name: 'Bingo lounge', usage: 'SERVICE' },
    { ...area, id: 'other', usage: 'OTHER' },
    { ...area, id: 'foreign', modelId: 'other' },
    { ...area, id: 'foreign-deck', deckId: 'foreign-deck' },
    { ...area, id: 'draft', modelStatus: 'DRAFT' },
  ] }).map(a => a.id), ['area'])
})
test('nonready selected model has no selectable area and gives a next step', () => {
  const draft = { ...venue, ship: { ...venue.ship, modelStatus: 'DRAFT' }, activityAreas: [area] }
  assert.deepEqual(effectiveActivityAreas(draft), [])
  assert.match(programModelBlocker(draft), /hoàn tất kiểm tra mô hình/)
})
