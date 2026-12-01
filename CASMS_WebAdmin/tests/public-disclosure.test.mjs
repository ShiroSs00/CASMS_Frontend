import assert from 'node:assert/strict'
import test from 'node:test'
import { renderToStaticMarkup } from 'react-dom/server'
import { decodePublicManifest, selectedPublicAreas, selectedPublicCabins } from '../src/features/ship-model-viewer/model.ts'
import { mapBookingCabins } from '../src/features/ship-model-viewer/customer-model-selection.ts'
import { CustomerModelScene } from '../src/features/ship-model-viewer/CustomerModelScene.tsx'
import { createElement } from 'react'

const fixture = () => ({
  assets: { exterior: 'public/exterior.glb' }, decks: [{ id: 'd1', number: 1, name: 'Boong chính', asset: 'public/decks/d1.glb' }],
  cabins: [{ id: 'c1', nodeName: 'c1', deckId: 'd1', deckNumber: 1, cabinNumber: '101', cabinType: 'INTERIOR', capacity: 2 }],
  areas: [{ id: 'raw-technical-id', nodeName: 'raw-technical-id', deckId: 'd1', deckNumber: 1, publicLabel: 'Hồ bơi' }],
})
test('public projection is independent of the technical manifest and accepts exterior-only disclosure', () => {
  const raw = fixture(), decoded = decodePublicManifest(raw)
  assert.deepEqual(decoded, raw)
  assert.notEqual(decoded, raw)
  assert.deepEqual(decodePublicManifest({ ...raw, decks: [] }).decks, [])
})
test('internal fields and raw asset fallback fail closed in the customer decoder', () => {
  for (const raw of [
    { ...fixture(), referenceSource: 'INTERNAL' },
    { ...fixture(), serviceDecks: [] },
    { ...fixture(), assets: { full: 'full.glb', exterior: 'public/exterior.glb' } },
    { ...fixture(), assets: { exterior: 'exterior.glb' } },
    { ...fixture(), decks: [{ ...fixture().decks[0], asset: 'deck.glb' }] },
    { ...fixture(), assets: { exterior: 'public/../full.glb' } },
    { ...fixture(), assets: { exterior: 'https://example.invalid/full.glb' } },
    { ...fixture(), areas: [{ ...fixture().areas[0], name: 'INTERNAL NAME' }] },
    { ...fixture(), areas: [{ ...fixture().areas[0], kind: 'engine' }] },
    { ...fixture(), areas: [{ ...fixture().areas[0], interiorDetails: ['SECRET'] }] },
    { ...fixture(), areas: [{ ...fixture().areas[0], publicLabel: '' }] },
    { ...fixture(), areas: [fixture().areas[0], fixture().areas[0]] },
  ]) assert.throws(() => decodePublicManifest(raw))
})
test('public area search uses only approved labels while cabin search keeps cabin context', () => {
  const manifest = decodePublicManifest(fixture())
  assert.equal(selectedPublicAreas(manifest, '', 'ho boi').length, 1)
  assert.equal(selectedPublicAreas(manifest, '', 'raw-technical-id').length, 0)
  assert.equal(selectedPublicAreas(manifest, 'another-deck', '').length, 0)
  assert.equal(selectedPublicCabins(manifest, '', '101').length, 1)
})
test('public model information never supplies booking availability or changes cabin identity', () => {
  const manifest = decodePublicManifest(fixture()), mappings = [{ modelId: 'c1', cabinId: 'live-cabin' }]
  assert.deepEqual(mapBookingCabins([{ cabinId: 'live-cabin', remainingCapacity: 0 }], mappings, manifest.cabins), [{ cabinId: 'live-cabin', remainingCapacity: 0, nodeName: 'c1' }])
  assert.deepEqual(mapBookingCabins([{ cabinId: 'live-cabin', remainingCapacity: 2 }], mappings, manifest.cabins), [{ cabinId: 'live-cabin', remainingCapacity: 2, nodeName: 'c1' }])
  assert.deepEqual(mapBookingCabins([{ cabinId: 'other-cabin', remainingCapacity: 2 }], mappings, manifest.cabins), [])
})
test('customer scene renders approved labels without technical area identifiers or details', () => {
  const html = renderToStaticMarkup(createElement(CustomerModelScene, { shipId: 'ship', modelId: 'model', manifest: decodePublicManifest(fixture()) }))
  assert.ok(html.includes('Hồ bơi'))
  assert.ok(html.includes('101'))
  assert.ok(!html.includes('raw-technical-id'))
  assert.ok(!html.includes('interiorDetails'))
})
