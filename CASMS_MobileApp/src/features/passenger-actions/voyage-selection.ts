import { create } from 'zustand';
import type { PersonalVoyage } from './passenger-api';

export type VoyageScope = { owner: string; apiUrl: string; signedInAt: number };
export type VoyageSelection = VoyageScope & {
  bookingId: string;
  bookingPassengerId: string;
  cruiseId?: string;
  itineraryId?: string | null;
  activationSeq?: number;
};
export type SingleVoyageStatus =
  | 'resolving'
  | 'selection-required'
  | 'ready'
  | 'switching'
  | 'no-voyage'
  | 'unavailable'
  | 'access-denied';
export type ActiveVoyageStatus = SingleVoyageStatus;
export type SingleVoyageResolution = { status: SingleVoyageStatus; voyage?: PersonalVoyage };

let activationCounter = 0;
function nextActivationSeq() {
  activationCounter += 1;
  return activationCounter;
}

export const useVoyageSelection = create<{
  selection: VoyageSelection | null;
  handledRoutes: Record<string, string>;
  switching: boolean;
}>(() => ({ selection: null, handledRoutes: {}, switching: false }));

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
const displayRank: Record<PersonalVoyage['cruiseStatus'], number> = {
  IN_PROGRESS: 0,
  PUBLISHED: 1,
  COMPLETED: 2,
  CANCELLED: 3,
  DRAFT: 4,
};

/** Advisory saved preference; must still be verified against live /itineraries/mine before use. */
export function restoredVoyageSelection(scope: VoyageScope, saved: unknown): VoyageSelection | null {
  if (!saved || typeof saved !== 'object') return null;
  const { bookingId, bookingPassengerId, cruiseId, itineraryId } = saved as Partial<VoyageSelection>;
  if (
    typeof bookingId !== 'string' || !uuid.test(bookingId)
    || typeof bookingPassengerId !== 'string' || !uuid.test(bookingPassengerId)
  ) {
    return null;
  }
  return {
    ...scope,
    bookingId: bookingId.toLowerCase(),
    bookingPassengerId: bookingPassengerId.toLowerCase(),
    ...(typeof cruiseId === 'string' && uuid.test(cruiseId) ? { cruiseId: cruiseId.toLowerCase() } : {}),
    ...(typeof itineraryId === 'string' && uuid.test(itineraryId) ? { itineraryId: itineraryId.toLowerCase() } : {}),
    activationSeq: nextActivationSeq(),
  };
}

/** Eligible personal voyages per Backend contract: Confirmed booking + Active participation. */
export function availableVoyages(rows: readonly PersonalVoyage[]) {
  return rows.filter(
    row => row.bookingStatus === 'Confirmed' && row.participationStatus === 'Active' && row.cruiseStatus !== 'CANCELLED' && row.cruiseStatus !== 'DRAFT',
  );
}

/** Display ordering for Voyage Picker UI only — never used to auto-select or grant authority. */
export function sortVoyagesForDisplay(rows: readonly PersonalVoyage[]) {
  return [...rows]
    .map((row, index) => ({ row, index }))
    .sort((a, b) => (displayRank[a.row.cruiseStatus] ?? 4) - (displayRank[b.row.cruiseStatus] ?? 4) || a.index - b.index)
    .map(item => item.row);
}

export function scopedSelection(scope: VoyageScope | null, selected: VoyageSelection | null) {
  return scope && selected && selected.owner === scope.owner && selected.apiUrl === scope.apiUrl
    && selected.signedInAt === scope.signedInAt ? selected : null;
}

/**
 * Multi-Voyage, Single Active Voyage resolver:
 * - If a verified selection/preference exists for this session, keep it if still eligible.
 * - If the current selection disappears, require explicit re-selection (never auto-switch).
 * - If no selection exists: 1 eligible voyage auto-activates; >1 requires Voyage Picker.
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
    if (match) return { status: 'ready', voyage: match };
    return eligible.length > 0 ? { status: 'selection-required' } : { status: 'no-voyage' };
  }
  if (eligible.length === 0) return { status: 'no-voyage' };
  if (eligible.length > 1) return { status: 'selection-required' };
  return { status: 'ready', voyage: eligible[0] };
}

export function resolveVoyage(
  scope: VoyageScope | null,
  selected: VoyageSelection | null,
  rows: readonly PersonalVoyage[],
): PersonalVoyage | undefined {
  return resolveSingleVoyage(scope, selected, rows).voyage;
}

/** Lock an already-resolved unique or verified preference voyage without switching voyages. */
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
    && typeof locked.activationSeq === 'number'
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
      activationSeq: locked?.activationSeq ?? nextActivationSeq(),
    },
    switching: false,
  });
  return resolution;
}

/** Explicit user selection from Voyage Picker. Always increments activationSeq to isolate A -> B -> A. */
export function selectActiveVoyage(
  scope: VoyageScope,
  rows: readonly PersonalVoyage[],
  bookingId: string,
  passengerId?: string,
) {
  const targetBooking = bookingId.toLowerCase();
  const targetPassenger = passengerId?.toLowerCase();
  const eligible = availableVoyages(rows).filter(row => row.bookingId === targetBooking);
  const row = targetPassenger
    ? eligible.find(item => item.bookingPassengerId === targetPassenger)
    : eligible.length === 1 ? eligible[0] : undefined;
  if (!row) return false;
  useVoyageSelection.setState({
    selection: {
      ...scope,
      bookingId: row.bookingId,
      bookingPassengerId: row.bookingPassengerId,
      cruiseId: row.cruiseId,
      itineraryId: row.itineraryId ?? null,
      activationSeq: nextActivationSeq(),
    },
    switching: false,
  });
  return true;
}

/** Compatibility export delegating explicit verified selection. */
export function chooseVoyage(
  scope: VoyageScope,
  rows: readonly PersonalVoyage[],
  bookingId: string,
  passengerId?: string,
) {
  return selectActiveVoyage(scope, rows, bookingId, passengerId);
}
