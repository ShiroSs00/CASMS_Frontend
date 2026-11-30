/** Choose using persisted operational classification, never technical names/kinds. */
export function preferredAreaDeck<T extends { id: string }>(
  decks: T[], areas: Array<{ id: string; deckId: string }>, usages: Array<{ id: string; area_usage: string }>,
) {
  const serviceIds = new Set(usages.filter(area => area.area_usage === 'SERVICE').map(area => area.id))
  const serviceDecks = new Set(areas.filter(area => serviceIds.has(area.id)).map(area => area.deckId))
  const areaDecks = new Set(areas.map(area => area.deckId))
  return decks.find(deck => serviceDecks.has(deck.id)) ?? decks.find(deck => areaDecks.has(deck.id)) ?? decks[0]
}
