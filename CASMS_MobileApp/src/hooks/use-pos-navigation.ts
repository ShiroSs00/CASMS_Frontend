import { router, usePathname, type Href } from 'expo-router';
import { useCallback, useEffect, useRef } from 'react';

export type PosRouteHref =
  | '/staff-pos'
  | '/staff-pos/services'
  | '/staff-pos/requests'
  | '/staff-pos/activities'
  | '/staff-pos/usage'
  | '/staff-pos/scanner'
  | '/staff-pos/session';

export type PosNavigationTarget =
  | PosRouteHref
  | { pathname: PosRouteHref; params?: Record<string, string | undefined> };

const FALLBACK_UNLOCK_MS = 650;

type PosNavLock = {
  target: string;
  scopeKey: string;
};

let activePosLock: PosNavLock | null = null;
let lastPosPath = '';
let lastPosScope = '';
let posFallbackTimer: ReturnType<typeof setTimeout> | null = null;
let posUnlockRaf: number | null = null;

function clearPosTimer() {
  if (posFallbackTimer !== null) {
    clearTimeout(posFallbackTimer);
    posFallbackTimer = null;
  }
  if (posUnlockRaf !== null && typeof cancelAnimationFrame === 'function') {
    cancelAnimationFrame(posUnlockRaf);
    posUnlockRaf = null;
  }
}

export function releasePosNavigationLock() {
  clearPosTimer();
  activePosLock = null;
}

function acquirePosLock(target: string, scopeKey: string): boolean {
  if (activePosLock) {
    if (activePosLock.scopeKey !== scopeKey) {
      releasePosNavigationLock();
    } else {
      return false;
    }
  }
  activePosLock = { target, scopeKey };
  clearPosTimer();
  posFallbackTimer = setTimeout(() => {
    activePosLock = null;
    posFallbackTimer = null;
  }, FALLBACK_UNLOCK_MS);
  return true;
}

/**
 * Mount inside ActiveSession (PosLayout) to tie POS navigation lock lifecycle strictly
 * to the active employee + terminal + area + cruise + session expiry scope.
 * Never depends on Passenger Active Voyage state.
 */
export function usePosNavigationLifecycle(scopeKey: string) {
  const pathname = usePathname();

  useEffect(() => {
    if (lastPosPath && lastPosPath !== pathname) {
      if (typeof requestAnimationFrame === 'function') {
        posUnlockRaf = requestAnimationFrame(() => {
          posUnlockRaf = null;
          releasePosNavigationLock();
        });
      } else {
        releasePosNavigationLock();
      }
    }
    lastPosPath = pathname;
  }, [pathname]);

  useEffect(() => {
    if (lastPosScope && lastPosScope !== scopeKey) {
      releasePosNavigationLock();
    }
    lastPosScope = scopeKey;
  }, [scopeKey]);

  useEffect(() => {
    return () => {
      releasePosNavigationLock();
    };
  }, []);
}

/**
 * Synchronous, scope-aware navigation guard for the POS workspace.
 * Prevents duplicate detail screens, repeated Back pops, and overlapping route transitions.
 * Never replaces mutation locks.
 */
export function usePosNavigation(scopeKey: string) {
  const pathname = usePathname();
  const pathnameRef = useRef(pathname);
  const scopeRef = useRef(scopeKey);

  useEffect(() => {
    pathnameRef.current = pathname;
  }, [pathname]);

  useEffect(() => {
    scopeRef.current = scopeKey;
  }, [scopeKey]);

  const navigate = useCallback((target: PosNavigationTarget) => {
    const targetPath = typeof target === 'string' ? target : target.pathname;
    if (typeof target === 'string' && pathnameRef.current === targetPath) return false;
    if (!acquirePosLock(targetPath, scopeRef.current)) return false;
    router.navigate(target as Href);
    return true;
  }, []);

  const goBack = useCallback((fallback: PosRouteHref = '/staff-pos') => {
    if (!acquirePosLock(`back:${fallback}`, scopeRef.current)) return false;
    if (router.canGoBack()) {
      router.back();
    } else if (pathnameRef.current !== fallback) {
      router.replace(fallback as Href);
    } else {
      releasePosNavigationLock();
      return false;
    }
    return true;
  }, []);

  return {
    pathname,
    navigate,
    goBack,
  };
}
