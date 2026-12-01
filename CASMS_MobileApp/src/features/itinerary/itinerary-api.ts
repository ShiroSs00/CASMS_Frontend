import { useQuery } from '@tanstack/react-query';

import { api, ApiError, getApiUrl } from '@/lib/api';
import { passengerKey, useSingleVoyage } from '@/features/passenger-actions/passenger-hooks';
import { useAuth } from '@/features/auth/session-store';
import { queryClient } from '@/lib/query-client';
import type { PersonalVoyage } from '@/features/passenger-actions/passenger-api';
import { resolveSingleVoyage, useVoyageSelection } from '@/features/passenger-actions/voyage-selection';

import { createItineraryApi } from './itinerary-client';
export type { CruiseDto, ItineraryDto, DayDto, StopDto, TourDto, GroupDto, HistoryDto } from './itinerary-client';
export const itineraryApi = createItineraryApi(api);

/** Compatibility adapter: only confirms the already-verified single voyage, never switches voyages. */
export function selectVoyage(owner: string, bookingId: string, bookingPassengerId?: string) {
  const { session, status } = useAuth.getState();
  if (!session || status !== 'authenticated' || session.user.id !== owner || session.expiresAt <= Date.now()) return false;
  const state = queryClient.getQueryState<PersonalVoyage[]>(passengerKey(owner, session.signedInAt, 'voyages'));
  if (!state?.data || state.error) return false;
  const resolution = resolveSingleVoyage(
    { owner, apiUrl: getApiUrl(), signedInAt: session.signedInAt },
    useVoyageSelection.getState().selection,
    state.data,
  );
  if (resolution.status !== 'ready' || !resolution.voyage) return false;
  if (resolution.voyage.bookingId !== bookingId.toLowerCase()) return false;
  if (bookingPassengerId && resolution.voyage.bookingPassengerId !== bookingPassengerId.toLowerCase()) return false;
  return true;
}

/** Adapter over Single Voyage Context so every itinerary, cruise and booking consumer shares one verified scope. */
export function useSelectedItinerary() {
  const single = useSingleVoyage();
  return {
    ...single.source,
    context: single.context,
    voyage: single.voyage,
    voyageStatus: single.status,
    itineraryId: single.itineraryId,
    booking: single.booking,
    person: single.person,
    cruise: single.cruise,
    cruiseError: single.cruiseError,
    refetchCruise: single.refetchCruise,
    userId: single.context.owner,
  };
}

export function useLiveItinerary() {
  const catalog = useSelectedItinerary();
  const { context, itineraryId, voyage } = catalog;
  const canRead = context.can('ITINERARY_READ') || context.can('CRUISE_READ');
  const detail = useQuery({
    queryKey: passengerKey(context.owner, context.auth.session?.signedInAt, 'itinerary', voyage?.cruiseId, itineraryId, context.can('CRUISE_READ')),
    queryFn: async ({ signal }) => itineraryApi.detail(itineraryId, signal, {
      history: false,
      cruise: context.can('CRUISE_READ'),
      expectedCruiseId: voyage?.cruiseId,
    }),
    enabled: canRead && !!itineraryId,
  });
  return {
    catalog,
    canRead,
    detail: {
      ...detail,
      data: !canRead || (detail.error instanceof ApiError && [401, 403, 404].includes(detail.error.status))
        ? undefined
        : detail.data,
    },
  };
}
