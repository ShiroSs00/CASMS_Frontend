import { create } from 'zustand';
import { registerSessionCleanup } from '@/features/auth/session-store';

export type TripSelectionScope = {
  apiUrl: string;
  owner: string;
  signedInAt: number;
};

type SelectedTripState = {
  scope: TripSelectionScope | null;
  bookingId: string | null;
  selectionSeq: number;
};

export const useSelectedTrip = create<SelectedTripState>(() => ({
  scope: null,
  bookingId: null,
  selectionSeq: 0,
}));

function matchesScope(a: TripSelectionScope | null, b: TripSelectionScope | null): boolean {
  if (!a || !b) return false;
  return a.apiUrl === b.apiUrl && a.owner === b.owner && a.signedInAt === b.signedInAt;
}

export function getScopedBookingId(scope: TripSelectionScope | null): string | null {
  const state = useSelectedTrip.getState();
  return matchesScope(state.scope, scope) ? state.bookingId : null;
}

export function setScopedBookingId(scope: TripSelectionScope, bookingId: string | null) {
  useSelectedTrip.setState(prev => ({ scope, bookingId, selectionSeq: prev.selectionSeq + 1 }));
}

export function clearSelectedTrip() {
  useSelectedTrip.setState(prev => ({ scope: null, bookingId: null, selectionSeq: prev.selectionSeq + 1 }));
}

// Automatically clear trip selection whenever session clears, logs out, or rotates scope.
registerSessionCleanup(async () => {
  clearSelectedTrip();
});
