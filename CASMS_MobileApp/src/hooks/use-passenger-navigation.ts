import { router, useGlobalSearchParams, usePathname, type Href } from 'expo-router';
import { useCallback, useEffect, useRef } from 'react';

import { useAuth } from '@/features/auth/session-store';
import { useVoyageSelection } from '@/features/passenger-actions/voyage-selection';

export type PassengerTabHref = '/home' | '/itinerary' | '/services' | '/notifications' | '/account';

const PASSENGER_TAB_ROUTES = new Set<string>(['/home', '/itinerary', '/services', '/notifications', '/account']);

/** Safety fallback timeout if a navigation call is a no-op or rejected silently by the native stack. */
const FALLBACK_UNLOCK_MS = 650;

type NavigationKind = 'detail' | 'tab' | 'replace' | 'back' | 'dismiss';

type NavigationLockState = {
  kind: NavigationKind;
  targetKey: string;
  scopeKey: string;
  startedAt: number;
};

let activeLock: NavigationLockState | null = null;
let lastKnownLocation = '';
let lastKnownScope = '';
let fallbackTimer: ReturnType<typeof setTimeout> | null = null;

function clearFallbackTimer() {
  if (fallbackTimer !== null) {
    clearTimeout(fallbackTimer);
    fallbackTimer = null;
  }
}

export function releasePassengerNavigationLock() {
  clearFallbackTimer();
  activeLock = null;
}

export function isPassengerTabRoute(pathname: string): pathname is PassengerTabHref {
  return PASSENGER_TAB_ROUTES.has(pathname);
}

function normalizeParams(params: Record<string, unknown> | undefined): string {
  if (!params) return '';
  const entries = Object.entries(params)
    .filter(([, value]) => value !== undefined && value !== null && value !== '')
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([key, value]) => `${key}=${Array.isArray(value) ? value.join(',') : String(value)}`);
  return entries.length ? `?${entries.join('&')}` : '';
}

export function serializeHref(href: Href): { pathname: string; key: string } {
  if (typeof href === 'string') {
    const [pathname, query = ''] = href.split('?');
    return { pathname, key: query ? `${pathname}?${query}` : pathname };
  }
  const pathname = typeof href.pathname === 'string' ? href.pathname : '';
  const query = normalizeParams(href.params as Record<string, unknown> | undefined);
  return { pathname, key: `${pathname}${query}` };
}

function acquireLock(kind: NavigationKind, targetKey: string, scopeKey: string): boolean {
  if (activeLock) {
    if (activeLock.scopeKey !== scopeKey) {
      releasePassengerNavigationLock();
    } else {
      return false;
    }
  }
  activeLock = { kind, targetKey, scopeKey, startedAt: Date.now() };
  clearFallbackTimer();
  fallbackTimer = setTimeout(() => {
    activeLock = null;
    fallbackTimer = null;
  }, FALLBACK_UNLOCK_MS);
  return true;
}

/**
 * Mount once at the root layout to synchronize the Passenger navigation lock
 * with real route transitions and auth/voyage scope changes.
 */
export function usePassengerNavigationLifecycle() {
  const pathname = usePathname();
  const params = useGlobalSearchParams();
  const owner = useAuth(state => state.session?.user.id ?? '');
  const signedInAt = useAuth(state => state.session?.signedInAt ?? 0);
  const activationSeq = useVoyageSelection(state => state.selection?.activationSeq ?? 0);

  const locationKey = `${pathname}${normalizeParams(params as Record<string, unknown>)}`;
  const scopeKey = `${owner}:${signedInAt}:${activationSeq}`;

  useEffect(() => {
    if (lastKnownLocation && lastKnownLocation !== locationKey) {
      releasePassengerNavigationLock();
    }
    lastKnownLocation = locationKey;
  }, [locationKey]);

  useEffect(() => {
    if (lastKnownScope && lastKnownScope !== scopeKey) {
      releasePassengerNavigationLock();
    }
    lastKnownScope = scopeKey;
  }, [scopeKey]);

  useEffect(() => {
    return () => {
      releasePassengerNavigationLock();
    };
  }, []);
}

/**
 * Synchronous, scope-aware navigation controller for the Passenger workspace.
 * Prevents duplicate detail pushes, repeated Back pops, and overlapping tab switches.
 * Never used by POS screens.
 */
export function usePassengerNavigation() {
  const pathname = usePathname();
  const params = useGlobalSearchParams();
  const authenticated = useAuth(state => state.status === 'authenticated');
  const owner = useAuth(state => state.session?.user.id ?? '');
  const signedInAt = useAuth(state => state.session?.signedInAt ?? 0);
  const activationSeq = useVoyageSelection(state => state.selection?.activationSeq ?? 0);

  const locationKey = `${pathname}${normalizeParams(params as Record<string, unknown>)}`;
  const scopeKey = `${owner}:${signedInAt}:${activationSeq}`;
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const openDetail = useCallback((href: Href) => {
    if (!mountedRef.current) return false;
    const { pathname: targetPath, key: targetKey } = serializeHref(href);
    if (!targetPath) return false;
    if (isPassengerTabRoute(targetPath)) {
      // Redirect accidental detail call to proper tab navigation.
      if (pathname === targetPath) return false;
      if (!acquireLock('tab', targetKey, scopeKey)) return false;
      try {
        if (isPassengerTabRoute(pathname)) {
          router.navigate(href);
        } else {
          router.dismissTo(href);
        }
        return true;
      } catch {
        releasePassengerNavigationLock();
        return false;
      }
    }
    if (locationKey === targetKey) return false;
    if (!acquireLock('detail', targetKey, scopeKey)) return false;
    try {
      router.push(href);
      return true;
    } catch {
      releasePassengerNavigationLock();
      return false;
    }
  }, [locationKey, pathname, scopeKey]);

  const openTab = useCallback((tabHref: PassengerTabHref) => {
    if (!mountedRef.current) return false;
    const { pathname: targetPath, key: targetKey } = serializeHref(tabHref);
    if (pathname === targetPath) return false;
    if (!acquireLock('tab', targetKey, scopeKey)) return false;
    try {
      if (isPassengerTabRoute(pathname)) {
        router.navigate(tabHref);
      } else {
        router.dismissTo(tabHref);
      }
      return true;
    } catch {
      try {
        router.navigate(tabHref);
        return true;
      } catch {
        releasePassengerNavigationLock();
        return false;
      }
    }
  }, [pathname, scopeKey]);

  const dismissToTab = useCallback((tabHref: PassengerTabHref) => {
    if (!mountedRef.current) return false;
    const { key: targetKey } = serializeHref(tabHref);
    if (!acquireLock('dismiss', targetKey, scopeKey)) return false;
    try {
      router.dismissTo(tabHref);
      return true;
    } catch {
      try {
        router.replace(tabHref);
        return true;
      } catch {
        releasePassengerNavigationLock();
        return false;
      }
    }
  }, [scopeKey]);

  const replaceScreen = useCallback((href: Href) => {
    if (!mountedRef.current) return false;
    const { key: targetKey } = serializeHref(href);
    if (!acquireLock('replace', targetKey, scopeKey)) return false;
    try {
      router.replace(href);
      return true;
    } catch {
      releasePassengerNavigationLock();
      return false;
    }
  }, [scopeKey]);

  const goBack = useCallback((fallbackHref?: Href) => {
    if (!mountedRef.current) return false;
    if (!acquireLock('back', `back:${locationKey}`, scopeKey)) return false;
    try {
      if (router.canGoBack()) {
        router.back();
      } else {
        router.replace(fallbackHref ?? (authenticated ? '/home' : '/login'));
      }
      return true;
    } catch {
      releasePassengerNavigationLock();
      return false;
    }
  }, [authenticated, locationKey, scopeKey]);

  return {
    openDetail,
    openTab,
    dismissToTab,
    replaceScreen,
    goBack,
    currentPathname: pathname,
  };
}
