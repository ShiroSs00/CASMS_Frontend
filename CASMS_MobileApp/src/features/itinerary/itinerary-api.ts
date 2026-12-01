import { useQuery } from '@tanstack/react-query';

import { api, ApiError, getApiUrl } from '@/lib/api';
import { passengerKey, useSingleVoyage } from '@/features/passenger-actions/passenger-hooks';
import { useAuth } from '@/features/auth/session-store';
import { queryClient } from '@/lib/query-client';
import type { PersonalVoyage } from '@/features/passenger-actions/passenger-api';
import { selectActiveVoyage } from '@/features/passenger-actions/voyage-selection';

import { createItineraryApi } from './itinerary-client';
export type { CruiseDto, ItineraryDto, DayDto, StopDto, TourDto, GroupDto, HistoryDto } from './itinerary-client';
export const itineraryApi = createItineraryApi(api);

/** Explicit verified selection from Voyage Picker only; never called from notifications, deep links, or recovery. */
export function selectVoyage(owner: string, bookingId: string, bookingPassengerId?: string) {
  const { session, status } = useAuth.getState();
  if (!session || status !== 'authenticated' || session.user.id !== owner || session.expiresAt <= Date.now()) return false;
  if (queryClient.isMutating() > 0) return false;
  const state = queryClient.getQueryState<PersonalVoyage[]>(passengerKey(owner, session.signedInAt, 'voyages'));
  if (!state?.data || state.error) return false;
  return selectActiveVoyage({ owner, apiUrl: getApiUrl(), signedInAt: session.signedInAt }, state.data, bookingId, bookingPassengerId);
}

/** Adapter over Active Voyage Context so every itinerary, cruise and booking consumer shares one verified scope. */
export function useSelectedItinerary() {
  const single = useSingleVoyage();
  return {
    ...single.source,
    context: single.context,
    voyage: single.voyage,
    voyageStatus: single.status,
    voyageCount: single.voyageCount,
    activationSeq: single.activationSeq,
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
  const { context, itineraryId, voyage, cruise } = catalog;
  const canRead = context.can('ITINERARY_READ') || context.can('CRUISE_READ');
  const hasVerifiedCruise = !!cruise && cruise.cruiseId === voyage?.cruiseId;
  const detail = useQuery({
    queryKey: passengerKey(context.owner, context.auth.session?.signedInAt, 'itinerary', voyage?.cruiseId, itineraryId, context.can('CRUISE_READ') && !hasVerifiedCruise),
    queryFn: async ({ signal }) => itineraryApi.detail(itineraryId, signal, {
      history: false,
      cruise: context.can('CRUISE_READ') && !hasVerifiedCruise,
      expectedCruiseId: voyage?.cruiseId,
    }),
    enabled: canRead && !!itineraryId,
  });
  const detailData = !canRead || (detail.error instanceof ApiError && [401, 403, 404].includes(detail.error.status))
    ? undefined
    : detail.data
      ? {
          ...detail.data,
          cruise: detail.data.cruise ?? (hasVerifiedCruise ? {
            cruiseId: cruise.cruiseId,
            cruiseName: cruise.cruiseName,
            shipName: cruise.shipName,
            status: cruise.status,
          } : null),
        }
      : undefined;
  return {
    catalog,
    canRead,
    detail: {
      ...detail,
      data: detailData,
    },
  };
}
