import { useEffect, useMemo, useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '@/features/auth/session-store';
import { isPassengerWorkspace } from '@/features/auth/workspace-navigation';
import { ApiError, getApiUrl } from '@/lib/api';
import { isTrimmedUuid } from '@/lib/validators';
import {
  changePassengerPassword,
  getBookingDetail,
  getPassengerHome,
  getPassengerProfile,
  getPassengerTripDetailWithMeta,
  listMyBookings,
  listPassengerTrips,
  updatePassengerProfile,
} from './passenger-clean-core-api';
import {
  loadEncryptedPassengerCache,
  recordPassengerCacheWriteFailure,
  recordPassengerCacheWriteSuccess,
  saveEncryptedPassengerCache,
} from '@/features/offline-clean-core/passenger-offline-cache';
import {
  hydrateScopedBookingId,
  setScopedBookingId,
  useSelectedTrip,
  type TripSelectionScope,
} from './passenger-trip-store';
import { validateTripDetailMatch } from './passenger-services-model';
import type { ChangePasswordRequest, PassengerProfileUpdateRequest } from './passenger-clean-core-types';

export function isVerifiedPassengerScope(
  scope: TripSelectionScope | null,
  nowMs = Date.now(),
  options?: { allowOfflineRead?: boolean },
): boolean {
  if (!scope) return false;
  const state = useAuth.getState();
  const liveOk =
    state.status === 'authenticated'
    && state.mode !== 'offline'
    && Boolean(state.session)
    && state.session!.expiresAt > nowMs
    && isPassengerWorkspace(state.session!.user)
    && state.session!.user.id === scope.owner
    && state.session!.signedInAt === scope.signedInAt
    && getApiUrl() === scope.apiUrl;
  if (liveOk) return true;

  if (options?.allowOfflineRead) {
    return (
      state.mode === 'offline'
      && state.offlineAuthority?.state === 'OFFLINE_RESUMED_VALID'
      && Boolean(state.offlineResumedSession)
      && state.offlineResumedSession!.expiresAt > nowMs
      && isPassengerWorkspace(state.offlineResumedSession!.user)
      && state.offlineResumedSession!.user.id === scope.owner
      && state.offlineResumedSession!.signedInAt === scope.signedInAt
      && getApiUrl() === scope.apiUrl
    );
  }
  return false;
}

/**
 * FIX-R01 + MOB07-R02: Single verified-scope execution wrapper for every private passenger read & mutation.
 * - Online mutations ALWAYS require live verified authority (`allowOfflineRead` defaults to false).
 * - Offline reads may explicitly pass `{ allowOfflineRead: true }` to serve encrypted cache under OFFLINE_RESUMED_VALID.
 */
export async function runInVerifiedPassengerScope<T>(
  scope: TripSelectionScope | null,
  operation: (verifiedScope: TripSelectionScope) => Promise<T>,
  options?: { allowOfflineRead?: boolean },
): Promise<T> {
  if (!scope || !isVerifiedPassengerScope(scope, Date.now(), options)) {
    throw new ApiError('Phiên đăng nhập hành khách không còn hợp lệ. Vui lòng đăng nhập lại.', 401, 'SCOPE_INVALID');
  }
  const snapshot: TripSelectionScope = {
    apiUrl: scope.apiUrl,
    owner: scope.owner,
    signedInAt: scope.signedInAt,
  };
  const result = await operation(snapshot);
  if (!isVerifiedPassengerScope(snapshot, Date.now(), options)) {
    throw new ApiError('Phiên đăng nhập đã thay đổi hoặc hết hạn trong lúc tải dữ liệu.', 401, 'SCOPE_CHANGED');
  }
  return result;
}

export function usePassengerScope(): { enabled: boolean; isOfflineMode: boolean; scope: TripSelectionScope | null } {
  const status = useAuth(state => state.status);
  const mode = useAuth(state => state.mode);
  const session = useAuth(state => state.session);
  const offlineResumedSession = useAuth(state => state.offlineResumedSession);
  const offlineAuthority = useAuth(state => state.offlineAuthority);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  const activeSession =
    status === 'authenticated' && mode !== 'offline' && session
      ? session
      : mode === 'offline' && offlineAuthority?.state === 'OFFLINE_RESUMED_VALID' && offlineResumedSession
        ? offlineResumedSession
        : null;
  const expiresAt = activeSession?.expiresAt ?? null;

  useEffect(() => {
    if (expiresAt === null) return;
    const delay = expiresAt - Date.now();
    if (delay <= 0) {
      const immediate = setTimeout(() => setNowMs(Date.now()), 0);
      return () => clearTimeout(immediate);
    }
    const timer = setTimeout(() => setNowMs(Date.now()), Math.min(delay + 50, 2_147_483_647));
    return () => clearTimeout(timer);
  }, [expiresAt]);

  const apiUrl = getApiUrl();
  const isValid = Boolean(activeSession && activeSession.expiresAt > nowMs && isPassengerWorkspace(activeSession.user));
  const isOfflineMode = isValid && mode === 'offline';
  const owner = isValid ? activeSession!.user.id : null;
  const signedInAt = isValid ? activeSession!.signedInAt : null;

  const scope = useMemo<TripSelectionScope | null>(() => {
    if (!owner || signedInAt === null) return null;
    return { apiUrl, owner, signedInAt };
  }, [apiUrl, owner, signedInAt]);

  return { enabled: scope !== null, isOfflineMode, scope };
}

export function ccPassengerKey(scope: TripSelectionScope | null, ...parts: readonly unknown[]) {
  return ['cc-passenger', scope?.apiUrl ?? 'none', scope?.owner ?? 'anon', scope?.signedInAt ?? 0, ...parts] as const;
}

function isOfflineNetworkError(error: unknown): boolean {
  return error instanceof ApiError && (error.status === 0 || error.code === 'NETWORK_ERROR' || error.code === 'TIMEOUT');
}

export type PassengerCachedResult<T> = {
  data: T;
  fromOfflineCache: boolean;
  cachedAtMs: number | null;
  staleNotice: string | null;
};

/**
 * MOB07-R05: Returns explicit cache provenance (`fromOfflineCache`, `cachedAtMs`, `staleNotice`)
 * so UI screens NEVER treat offline cached snapshots as fresh server responses.
 */
export async function fetchPassengerWithEncryptedCacheWithMeta<T>(
  scope: TripSelectionScope,
  cacheKey: string,
  fetcher: () => Promise<T>,
  options?: { preferCacheOnly?: boolean },
): Promise<PassengerCachedResult<T>> {
  const cacheScope = { apiUrl: scope.apiUrl, ownerUserId: scope.owner };
  if (options?.preferCacheOnly) {
    const cached = await loadEncryptedPassengerCache<T>(cacheScope, cacheKey).catch(() => null);
    if (cached) {
      return {
        data: cached.data,
        fromOfflineCache: true,
        cachedAtMs: cached.cachedAtMs,
        staleNotice: cached.staleNotice,
      };
    }
    throw new ApiError('Chưa có dữ liệu ngoại tuyến được lưu tạm cho mục này.', 0, 'OFFLINE_CACHE_MISS');
  }
  try {
    const fresh = await fetcher();
    void saveEncryptedPassengerCache(cacheScope, cacheKey, fresh).then(
      () => recordPassengerCacheWriteSuccess(cacheScope, cacheKey),
      err => {
        recordPassengerCacheWriteFailure(cacheScope, cacheKey, err);
      },
    );
    return { data: fresh, fromOfflineCache: false, cachedAtMs: null, staleNotice: null };
  } catch (error) {
    if (isOfflineNetworkError(error)) {
      const cached = await loadEncryptedPassengerCache<T>(cacheScope, cacheKey).catch(() => null);
      if (cached) {
        return {
          data: cached.data,
          fromOfflineCache: true,
          cachedAtMs: cached.cachedAtMs,
          staleNotice: cached.staleNotice,
        };
      }
    }
    throw error;
  }
}

export async function fetchPassengerWithEncryptedCache<T>(
  scope: TripSelectionScope,
  cacheKey: string,
  fetcher: () => Promise<T>,
): Promise<T> {
  const res = await fetchPassengerWithEncryptedCacheWithMeta(scope, cacheKey, fetcher);
  return res.data;
}

export function usePassengerHomeQuery() {
  const { enabled, isOfflineMode, scope } = usePassengerScope();
  const query = useQuery({
    queryKey: ccPassengerKey(scope, 'home', isOfflineMode ? 'offline' : 'live'),
    queryFn: ({ signal }) =>
      runInVerifiedPassengerScope(
        scope,
        s =>
          fetchPassengerWithEncryptedCacheWithMeta(s, 'home', () => getPassengerHome(signal, s.owner), {
            preferCacheOnly: isOfflineMode,
          }),
        { allowOfflineRead: isOfflineMode },
      ),
    enabled,
    networkMode: isOfflineMode ? 'always' : 'online',
    retry: isOfflineMode ? 0 : 1,
  });
  return {
    ...query,
    data: query.data?.data,
    fromOfflineCache: query.data?.fromOfflineCache ?? false,
    cachedAtMs: query.data?.cachedAtMs ?? null,
    staleNotice: query.data?.staleNotice ?? null,
  };
}

export function usePassengerTripsQuery() {
  const { enabled, isOfflineMode, scope } = usePassengerScope();
  const query = useQuery({
    queryKey: ccPassengerKey(scope, 'trips', isOfflineMode ? 'offline' : 'live'),
    queryFn: ({ signal }) =>
      runInVerifiedPassengerScope(
        scope,
        s =>
          fetchPassengerWithEncryptedCacheWithMeta(s, 'trips', () => listPassengerTrips(signal), {
            preferCacheOnly: isOfflineMode,
          }),
        { allowOfflineRead: isOfflineMode },
      ),
    enabled,
    networkMode: isOfflineMode ? 'always' : 'online',
    retry: isOfflineMode ? 0 : 1,
  });
  return {
    ...query,
    data: query.data?.data,
    fromOfflineCache: query.data?.fromOfflineCache ?? false,
    cachedAtMs: query.data?.cachedAtMs ?? null,
    staleNotice: query.data?.staleNotice ?? null,
  };
}

/**
 * MOB-10.1 R04: Resolves the active bookingId for a passenger screen while strictly verifying
 * any deep-link `requestedBookingId` against the current principal's authorized trips list
 * (online or authorized offline cache).
 * - Foreign or invalid UUID deep-links are NEVER used.
 * - Valid deep-links are returned directly WITHOUT mutating the user's persisted selection.
 */
export function resolveAuthorizedBookingId(params: {
  enabled: boolean;
  scope: TripSelectionScope | null;
  tripsSuccess: boolean;
  trips: readonly { bookingId: string }[] | undefined;
  storedScope: TripSelectionScope | null;
  storedBookingId: string | null;
  home?: {
    currentTripConflict?: boolean;
    currentTrip?: { bookingId?: string } | null;
    nearestUpcomingTrip?: { bookingId?: string } | null;
  } | null;
  requestedBookingId?: string | null;
}): string | null {
  const { enabled, scope, tripsSuccess, trips, storedScope, storedBookingId, home, requestedBookingId } = params;
  if (!enabled || !scope || !tripsSuccess || !trips || trips.length === 0) return null;

  const canonicalByLower = new Map<string, string>();
  for (const trip of trips) {
    canonicalByLower.set(trip.bookingId.toLowerCase(), trip.bookingId);
  }

  if (typeof requestedBookingId === 'string' && isTrimmedUuid(requestedBookingId)) {
    const matched = canonicalByLower.get(requestedBookingId.trim().toLowerCase());
    if (matched) return matched;
  }

  if (
    storedScope
    && storedBookingId
    && storedScope.apiUrl === scope.apiUrl
    && storedScope.owner.toLowerCase() === scope.owner.toLowerCase()
    && storedScope.signedInAt === scope.signedInAt
  ) {
    const matchedStored = canonicalByLower.get(storedBookingId.toLowerCase());
    if (matchedStored) return matchedStored;
  }

  // Never auto-select when Backend reports multiple conflicting active trips.
  if (home?.currentTripConflict) return null;

  if (home?.currentTrip?.bookingId) {
    const matchedCurrent = canonicalByLower.get(home.currentTrip.bookingId.toLowerCase());
    if (matchedCurrent) return matchedCurrent;
  }
  if (home?.nearestUpcomingTrip?.bookingId) {
    const matchedUpcoming = canonicalByLower.get(home.nearestUpcomingTrip.bookingId.toLowerCase());
    if (matchedUpcoming) return matchedUpcoming;
  }
  if (trips.length === 1) return trips[0].bookingId;
  return null;
}

export function useActiveBookingId(requestedBookingId?: string | null): string | null {
  const { enabled, scope } = usePassengerScope();
  const storedScope = useSelectedTrip(state => state.scope);
  const storedBookingId = useSelectedTrip(state => state.bookingId);
  const home = usePassengerHomeQuery();
  const trips = usePassengerTripsQuery();

  // MOB09-F02 (UX-01): Hydrate persisted trip selection for the exact (apiUrl, owner, signedInAt) scope.
  const scopeApiUrl = scope?.apiUrl ?? null;
  const scopeOwner = scope?.owner ?? null;
  const scopeSignedInAt = scope?.signedInAt ?? null;
  useEffect(() => {
    if (!enabled || !scopeApiUrl || !scopeOwner || scopeSignedInAt === null) return;
    void hydrateScopedBookingId({ apiUrl: scopeApiUrl, owner: scopeOwner, signedInAt: scopeSignedInAt });
  }, [enabled, scopeApiUrl, scopeOwner, scopeSignedInAt]);

  const validIds = useMemo(
    () => (trips.isSuccess && trips.data ? new Set(trips.data.map(t => t.bookingId.toLowerCase())) : null),
    [trips.data, trips.isSuccess],
  );

  // Gracefully clear stale/mismatched selection once authoritative (or cached offline) trips list loads.
  useEffect(() => {
    if (!enabled || !scope || !validIds || !storedScope || !storedBookingId) return;
    const sameScope =
      storedScope.apiUrl === scope.apiUrl
      && storedScope.owner.toLowerCase() === scope.owner.toLowerCase()
      && storedScope.signedInAt === scope.signedInAt;
    if (sameScope && !validIds.has(storedBookingId.toLowerCase())) {
      setScopedBookingId(scope, null);
    }
  }, [enabled, scope, storedBookingId, storedScope, validIds]);

  return resolveAuthorizedBookingId({
    enabled,
    scope,
    tripsSuccess: trips.isSuccess,
    trips: trips.data,
    storedScope,
    storedBookingId,
    home: home.data,
    requestedBookingId,
  });
}

export function useTripDetailQuery(bookingId: string | null | undefined) {
  const { enabled, isOfflineMode, scope } = usePassengerScope();
  const query = useQuery({
    queryKey: ccPassengerKey(scope, 'trip-detail', bookingId ?? 'none', isOfflineMode ? 'offline' : 'live'),
    queryFn: ({ signal }) =>
      runInVerifiedPassengerScope(
        scope,
        async s => {
          const cacheScope = { apiUrl: s.apiUrl, ownerUserId: s.owner };
          const key = `trip-detail:${bookingId!.toLowerCase()}`;
          if (isOfflineMode) {
            const cached = await loadEncryptedPassengerCache<Awaited<ReturnType<typeof getPassengerTripDetailWithMeta>>['data']>(
              cacheScope,
              key,
            ).catch(() => null);
            if (cached) {
              return {
                data: cached.data,
                requestStartedAtMs: null as number | null,
                requestGeneration: 0,
                fromOfflineCache: true as const,
                cachedAtMs: cached.cachedAtMs,
                staleNotice: cached.staleNotice,
              };
            }
            throw new ApiError('Chưa có chi tiết chuyến đi lưu tạm ngoại tuyến.', 0, 'OFFLINE_CACHE_MISS');
          }
          try {
            // FIX-18: Propagate response-specific requestStartedAtMs and requestGeneration through the real query hook.
            const res = await getPassengerTripDetailWithMeta(bookingId!, signal);
            void saveEncryptedPassengerCache(cacheScope, key, res.data).then(
              () => recordPassengerCacheWriteSuccess(cacheScope, key),
              err => {
                recordPassengerCacheWriteFailure(cacheScope, key, err);
              },
            );
            return { ...res, fromOfflineCache: false as const, cachedAtMs: null as number | null, staleNotice: null as string | null };
          } catch (error) {
            if (isOfflineNetworkError(error)) {
              const cached = await loadEncryptedPassengerCache<Awaited<ReturnType<typeof getPassengerTripDetailWithMeta>>['data']>(
                cacheScope,
                key,
              ).catch(() => null);
              if (cached) {
                return {
                  data: cached.data,
                  requestStartedAtMs: null as number | null,
                  requestGeneration: 0,
                  fromOfflineCache: true as const,
                  cachedAtMs: cached.cachedAtMs,
                  staleNotice: cached.staleNotice,
                };
              }
            }
            throw error;
          }
        },
        { allowOfflineRead: isOfflineMode },
      ),
    enabled: enabled && Boolean(bookingId),
    networkMode: isOfflineMode ? 'always' : 'online',
    retry: isOfflineMode ? 0 : 1,
  });
  // Guarantee response.bookingId strictly matches the requested bookingId.
  const matched = validateTripDetailMatch(query.data?.data, bookingId);
  const fromCache = Boolean(query.data?.fromOfflineCache);
  return {
    ...query,
    data: matched ?? undefined,
    // MOB07-R05: Cached trip detail MUST NEVER supply a fresh requestStartedAtMs for QR reconciliation!
    responseRequestStartedAtMs: matched && !fromCache ? (query.data?.requestStartedAtMs ?? null) : null,
    fromOfflineCache: fromCache,
    cachedAtMs: matched ? (query.data?.cachedAtMs ?? null) : null,
    staleNotice: matched ? (query.data?.staleNotice ?? null) : null,
    responseRequestGeneration: matched ? (query.data?.requestGeneration ?? null) : null,
  };
}

export function useMyBookingsQuery() {
  const { enabled, scope } = usePassengerScope();
  return useQuery({
    queryKey: ccPassengerKey(scope, 'bookings'),
    queryFn: ({ signal }) => runInVerifiedPassengerScope(scope, s => listMyBookings(signal, s.owner)),
    enabled,
  });
}

export function useBookingDetailQuery(bookingId: string | null | undefined) {
  const { enabled, isOfflineMode, scope } = usePassengerScope();
  return useQuery({
    queryKey: ccPassengerKey(scope, 'booking-detail', bookingId ?? 'none'),
    queryFn: ({ signal }) => runInVerifiedPassengerScope(scope, s => getBookingDetail(bookingId!, signal, s.owner)),
    enabled: enabled && !isOfflineMode && Boolean(bookingId),
  });
}

export function usePassengerProfileQuery() {
  const { enabled, scope } = usePassengerScope();
  return useQuery({
    queryKey: ccPassengerKey(scope, 'profile'),
    queryFn: ({ signal }) => runInVerifiedPassengerScope(scope, s => getPassengerProfile(signal, s.owner)),
    enabled,
  });
}

export function useUpdatePassengerProfileMutation() {
  const queryClient = useQueryClient();
  const { scope } = usePassengerScope();
  return useMutation({
    mutationFn: (body: PassengerProfileUpdateRequest) =>
      runInVerifiedPassengerScope(scope, s => updatePassengerProfile(body, s.owner)),
    onSuccess: (updated) => {
      if (!scope || !isVerifiedPassengerScope(scope)) return;
      if (updated.userId.toLowerCase() !== scope.owner.toLowerCase()) return;
      queryClient.setQueryData(ccPassengerKey(scope, 'profile'), updated);
      void queryClient.invalidateQueries({ queryKey: ccPassengerKey(scope, 'home') });
    },
  });
}

export function useChangePassengerPasswordMutation() {
  const { scope } = usePassengerScope();
  return useMutation({
    mutationFn: (body: ChangePasswordRequest) =>
      runInVerifiedPassengerScope(scope, () => changePassengerPassword(body)),
  });
}
