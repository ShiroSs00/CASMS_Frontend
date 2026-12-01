import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useMemo } from 'react';
import { api, ApiError, getApiUrl } from '@/lib/api';
import { useAuth } from '@/features/auth/session-store';
import { isPassengerWorkspace } from '@/features/auth/workspace-navigation';
import { createPassengerApi } from './passenger-api';
import { personalPermissions, voyageAllowsActions, voyagePassenger } from './passenger-model';
import {
  availableVoyages,
  bindVerifiedVoyage,
  resolveSingleVoyage,
  selectActiveVoyage,
  sortVoyagesForDisplay,
  useVoyageSelection,
  type SingleVoyageStatus,
} from './voyage-selection';

export const passengerApi = createPassengerApi(api);
export function passengerKey(owner?: string, signedInAt?: number, ...parts: readonly unknown[]) {
  return ['passenger', getApiUrl(), owner, signedInAt, ...parts];
}

export function usePassengerContext() {
  const status = useAuth(state => state.status);
  const mode = useAuth(state => state.mode);
  const session = useAuth(state => state.session);
  const owner = session?.user.id;
  // Staff endpoints can return all passengers. These screens are personal views.
  const personal = isPassengerWorkspace(session?.user);
  const live = status === 'authenticated' && mode === 'live' && personal;
  const me = useQuery({
    queryKey: passengerKey(owner, session?.signedInAt, 'me'),
    queryFn: ({ signal }) => passengerApi.me(signal),
    enabled: live,
  });
  const permissions = personalPermissions(owner, me.data);
  const error = me.error ?? (me.data && permissions === null
    ? new Error('Thông tin phiên không còn khớp tài khoản hành khách. Vui lòng đăng nhập lại.')
    : null);
  const auth = useMemo(() => ({ status, mode, session }), [status, mode, session]);
  return {
    auth,
    owner,
    me,
    error,
    live,
    ready: live && permissions !== null && !error,
    can: (permission: string) => live && !error && !!permissions?.includes(permission),
  };
}

export function usePassengerQuery<T>(
  key: readonly unknown[],
  fetcher: (signal: AbortSignal) => Promise<T>,
  permission: string | readonly string[],
  enabled = true,
) {
  const context = usePassengerContext();
  const allowed = context.ready && (typeof permission === 'string' ? context.can(permission) : permission.some(context.can));
  const query = useQuery({
    queryKey: passengerKey(context.owner, context.auth.session?.signedInAt, ...key),
    queryFn: ({ signal }) => fetcher(signal),
    enabled: allowed && enabled,
  });
  const denied = query.error instanceof ApiError && [401, 403, 404].includes(query.error.status);
  return { ...query, data: allowed && enabled && !denied ? query.data : undefined };
}

export function usePassengerAction<T = unknown>() {
  const client = useQueryClient();
  const owner = useAuth(state => state.session?.user.id);
  const signedInAt = useAuth(state => state.session?.signedInAt);
  return useMutation({
    retry: false,
    mutationFn: async (action: (assertCurrent: () => void) => Promise<T>) => {
      function assertCurrent() {
        const { session, status } = useAuth.getState();
        if (!session || status !== 'authenticated' || session.expiresAt <= Date.now() || session.user.id !== owner || session.signedInAt !== signedInAt
          || !session.user.roles.length || !session.user.roles.every(role => role === 'PASSENGER')) {
          throw new Error('Phiên đăng nhập đã thay đổi. Hãy tải lại để kiểm tra kết quả thao tác.');
        }
      }
      assertCurrent();
      const result = await action(assertCurrent);
      assertCurrent();
      return { result, owner };
    },
    onSettled: async () => {
      const session = useAuth.getState().session;
      if (session?.user.id === owner && session?.signedInAt === signedInAt) {
        await client.invalidateQueries({ queryKey: passengerKey(owner, signedInAt) });
      }
    },
  });
}

/** Shared Active Voyage Context backed by the verified /itineraries/mine query cache. */
export function useSingleVoyage() {
  const client = useQueryClient();
  const context = usePassengerContext();
  const locked = useVoyageSelection(state => state.selection);
  const switching = useVoyageSelection(state => state.switching);
  const owner = context.owner;
  const signedInAt = context.auth.session?.signedInAt;
  const apiUrl = getApiUrl();
  const scope = useMemo(
    () => (owner && signedInAt !== undefined ? { owner, apiUrl, signedInAt } : null),
    [owner, apiUrl, signedInAt],
  );

  const voyagesQuery = usePassengerQuery(['voyages'], passengerApi.voyages, 'BOOKING_READ');
  const rows = useMemo(
    () => (context.ready && context.can('BOOKING_READ') && !(voyagesQuery.error instanceof ApiError && [401, 403].includes(voyagesQuery.error.status))
      ? voyagesQuery.data ?? []
      : []),
    [context, voyagesQuery.data, voyagesQuery.error],
  );
  const eligibleVoyages = useMemo(() => sortVoyagesForDisplay(availableVoyages(rows)), [rows]);

  const resolution = useMemo(() => resolveSingleVoyage(scope, locked, rows), [scope, locked, rows]);
  const voyage = voyagesQuery.isSuccess && !voyagesQuery.error && resolution.status === 'ready'
    ? resolution.voyage
    : undefined;

  useEffect(() => {
    if (scope && context.ready && context.can('BOOKING_READ') && voyagesQuery.isSuccess && !voyagesQuery.error) {
      bindVerifiedVoyage(scope, rows);
    }
  }, [scope, context, voyagesQuery.isSuccess, voyagesQuery.error, rows]);

  let status: SingleVoyageStatus;
  if (switching) {
    status = 'switching';
  } else if (!context.live || context.auth.status === 'restoring' || (!context.ready && !context.error)) {
    status = 'resolving';
  } else if (context.error) {
    status = context.error instanceof ApiError && [401, 403].includes(context.error.status) ? 'access-denied' : 'unavailable';
  } else if (!context.can('BOOKING_READ')) {
    status = 'access-denied';
  } else if (voyagesQuery.error) {
    status = voyagesQuery.error instanceof ApiError && [401, 403].includes(voyagesQuery.error.status)
      ? 'access-denied'
      : 'unavailable';
  } else if (!voyagesQuery.isSuccess) {
    status = 'resolving';
  } else {
    status = resolution.status;
  }

  const bookingId = voyage?.bookingId ?? '';
  const bookingPassengerId = voyage?.bookingPassengerId ?? '';
  const cruiseId = voyage?.cruiseId ?? '';
  const itineraryId = voyage?.itineraryId ?? '';
  const activationSeq = locked?.owner === owner && locked?.signedInAt === signedInAt ? locked?.activationSeq ?? 0 : 0;

  const booking = usePassengerQuery(
    ['booking', bookingId],
    signal => passengerApi.booking(bookingId, signal),
    'BOOKING_READ',
    !!bookingId && !switching,
  );
  const person = voyagePassenger(voyage, booking.error ? undefined : booking.data, context.ready ? context.me.data?.passengerId : null);
  const cruiseQuery = usePassengerQuery(
    ['cruise', cruiseId],
    signal => passengerApi.voyageCruise(cruiseId, signal),
    'CRUISE_READ',
    !!cruiseId && !switching,
  );
  const cruise = context.can('CRUISE_READ') ? cruiseQuery.data : undefined;
  const lifecycle = cruise?.status ?? voyage?.cruiseStatus;
  const allowsActions = voyageAllowsActions(lifecycle);
  const ready = status === 'ready'
    && !!voyage
    && !!person
    && !voyagesQuery.error
    && !voyagesQuery.isFetching
    && !booking.error
    && !booking.isFetching
    && allowsActions;

  const selectVoyage = useCallback((targetBookingId: string, targetBookingPassengerId: string): { ok: boolean; reason?: 'busy' | 'invalid' } => {
    if (!scope || !context.ready || voyagesQuery.error) return { ok: false, reason: 'invalid' };
    if (client.isMutating() > 0) return { ok: false, reason: 'busy' };
    const applied = selectActiveVoyage(scope, rows, targetBookingId, targetBookingPassengerId);
    if (!applied) return { ok: false, reason: 'invalid' };
    // Cancel in-flight reads from the previous voyage without clearing the voyages catalogue itself.
    void client.cancelQueries({
      predicate: query =>
        query.queryKey[0] === 'passenger'
        && query.queryKey[1] === apiUrl
        && query.queryKey[2] === owner
        && query.queryKey[3] === signedInAt
        && query.queryKey[4] !== 'me'
        && query.queryKey[4] !== 'voyages'
        && query.queryKey[4] !== 'notifications',
    });
    return { ok: true };
  }, [scope, context.ready, voyagesQuery.error, client, rows, apiUrl, owner, signedInAt]);

  return {
    context,
    source: voyagesQuery,
    status,
    voyage,
    voyageCount: eligibleVoyages.length,
    eligibleVoyages,
    selectVoyage,
    activationSeq,
    booking,
    person,
    cruise,
    cruiseError: cruiseQuery.error,
    refetchCruise: cruiseQuery.refetch,
    bookingId,
    bookingPassengerId,
    cruiseId,
    itineraryId,
    shipId: cruise?.shipId ?? '',
    lifecycle,
    allowsActions,
    ready,
  };
}

export const useActiveVoyage = useSingleVoyage;
