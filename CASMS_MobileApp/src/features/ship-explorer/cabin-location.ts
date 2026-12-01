import type { CabinMapping, PublicCabin, PublicDeck, PublicManifest } from './public-model-contracts';

export type PassengerCabinLocationResult =
  | { status: 'found'; cabin: PublicCabin; deck: PublicDeck; nodeName: string }
  | { status: 'unassigned' }
  | { status: 'unmapped' };

/**
 * Strict 1-to-1 cabin location resolver:
 * BookingPassenger.cabinId -> cabinMappings -> unique PublicCabin node -> PublicDeck.
 * Never guesses by cabin number or falls back to the first cabin.
 */
export function resolvePassengerCabinLocation(input: {
  cabinId?: string | null;
  cabinMappings: readonly CabinMapping[];
  manifest: PublicManifest;
}): PassengerCabinLocationResult {
  const cabinId = input.cabinId?.trim();
  if (!cabinId) return { status: 'unassigned' };

  const links = input.cabinMappings.filter(
    mapping => mapping.cabinId.toLowerCase() === cabinId.toLowerCase(),
  );
  if (links.length !== 1) return { status: 'unmapped' };

  const targetModelId = links[0].modelId;
  const reverseLinks = input.cabinMappings.filter(mapping => mapping.modelId === targetModelId);
  if (reverseLinks.length !== 1) return { status: 'unmapped' };

  const matches = input.manifest.cabins.filter(
    cabin => cabin.id === targetModelId || cabin.nodeName === targetModelId,
  );
  if (matches.length !== 1) return { status: 'unmapped' };

  const cabin = matches[0];
  const deck = input.manifest.decks.find(item => item.id === cabin.deckId);
  if (!deck) return { status: 'unmapped' };

  return {
    status: 'found',
    cabin,
    deck,
    nodeName: cabin.nodeName,
  };
}
