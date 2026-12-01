import { create } from 'zustand';
import type { PersonalVoyage } from './passenger-api';

export type VoyageScope = { owner: string; apiUrl: string; signedInAt: number };
export type VoyageSelection = VoyageScope & {
  bookingId: string;
  bookingPassengerId: string;
  cruiseId?: string;
  itineraryId?: string | null;
};
export type SingleVoyageStatus = 'resolving' | 'ready' | 'no-voyage' | 'ambiguous' | 'unavailable' | 'access-denied';
export type SingleVoyageResolution = { status: SingleVoyageStatus; voyage?: PersonalVoyage };

export const useVoyageSelection = create<{
  selection: VoyageSelection | null;
  handledRoutes: Record<string, string>;
}>(() => ({ selection: null, handledRoutes: {} }));

export const voyageScopeKey = (scope: VoyageScope | null) =>
  scope ? JSON.stringify([scope.apiUrl, scope.owner, scope.signedInAt]) : '';

export function forgetVoyageRoute(key: string) {
  useVoyageSelection.setState(state => {
    const handledRoutes = { ...state.handledRoutes };
    delete handledRoutes[key];
    return { handledRoutes };
  });
}

const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

/** Local persisted voyage metadata is advisory only and never establishes authority on its own. */
export function restoredVoyageSelection(scope: VoyageScope, saved: unknown): VoyageSelection | null {
  if (!saved || typeof saved !== 'object') return null;
  const { bookingId, bookingPassengerId, cruiseId, itineraryId } = saved as Partial<VoyageSelection>;
  if (typeof bookingId !== 'string' || !uuid.test(bookingId)
    || typeof bookingPassengerId !== 'string' || !uuid.test(bookingPassengerId)) {
    return null;
  }
  return {
    ...scope,
    bookingId: bookingId.toLowerCase(),
    bookingPassengerId: bookingPassengerId.toLowerCase(),
    ...(typeof cruiseId === 'string' && uuid.test(cruiseId) ? { cruiseId: cruiseId.toLowerCase() } : {}),
    ...(typeof itineraryId === 'string' && uuid.test(itineraryId) ? { itineraryId: itineraryId.toLowerCase() } : {}),
  };
}

/** Eligible personal voyages per Backend contract: Confirmed booking + Active participation. */
export function availableVoyages(rows: readonly PersonalVoyage[]) {
  return rows.filter(row => row.bookingStatus === 'Confirmed' && row.participationStatus === 'Active');
}

export function scopedSelection(scope: VoyageScope | null, selected: VoyageSelection | null) {
  return scope && selected && selected.owner === scope.owner && selected.apiUrl === scope.apiUrl
    && selected.signedInAt === scope.signedInAt ? selected : null;
}

/**
 * Resolve a single verified voyage strictly without guessing or ranking.
 * - If a session-locked voyage already exists, it must still be present; never silently switch.
 * - If no voyage is locked yet, only a unique eligible voyage is accepted; multiple rows are ambiguous.
 */
export function resolveSingleVoyage(
  scope: VoyageScope | null,
  selected: VoyageSelection | null,
  rows: readonly PersonalVoyage[],
): SingleVoyageResolution {
  if (!scope) return { status: 'resolving' };
  const eligible = availableVoyages(rows);
  const locked = scopedSelection(scope, selected);
  if (locked) {
    const match = eligible.find(row =>
      row.bookingId === locked.bookingId
      && row.bookingPassengerId === locked.bookingPassengerId
      && (!locked.cruiseId || row.cruiseId === locked.cruiseId),
    );
    return match ? { status: 'ready', voyage: match } : { status: 'unavailable' };
  }
  if (eligible.length === 0) return { status: 'no-voyage' };
  if (eligible.length > 1) return { status: 'ambiguous' };
  return { status: 'ready', voyage: eligible[0] };
}

export function resolveVoyage(
  scope: VoyageScope | null,
  selected: VoyageSelection | null,
  rows: readonly PersonalVoyage[],
): PersonalVoyage | undefined {
  return resolveSingleVoyage(scope, selected, rows).voyage;
}

/** Lock the single server-verified voyage for the active session epoch. Never switches voyages. */
export function bindVerifiedVoyage(scope: VoyageScope, rows: readonly PersonalVoyage[]): SingleVoyageResolution {
  const current = useVoyageSelection.getState().selection;
  const resolution = resolveSingleVoyage(scope, current, rows);
  if (resolution.status !== 'ready' || !resolution.voyage) return resolution;
  const voyage = resolution.voyage;
  const locked = scopedSelection(scope, current);
  if (
    locked
    && locked.bookingId === voyage.bookingId
    && locked.bookingPassengerId === voyage.bookingPassengerId
    && locked.cruiseId === voyage.cruiseId
    && (locked.itineraryId ?? null) === (voyage.itineraryId ?? null)
  ) {
    return resolution;
  }
  useVoyageSelection.setState({
    selection: {
      ...scope,
      bookingId: voyage.bookingId,
      bookingPassengerId: voyage.bookingPassengerId,
      cruiseId: voyage.cruiseId,
      itineraryId: voyage.itineraryId ?? null,
    },
  });
  return resolution;
}

/** Compatibility guard: confirms an already-verified single voyage only; never switches voyages. */
export function chooseVoyage(
  scope: VoyageScope,
  rows: readonly PersonalVoyage[],
  bookingId: string,
  passengerId?: string,
) {
  const resolution = resolveSingleVoyage(scope, useVoyageSelection.getState().selection, rows);
  if (resolution.status !== 'ready' || !resolution.voyage) return false;
  const row = resolution.voyage;
  if (row.bookingId !== bookingId.toLowerCase()) return false;
  if (passengerId && row.bookingPassengerId !== passengerId.toLowerCase()) return false;
  bindVerifiedVoyage(scope, rows);
  return true;
}
