import { router, usePathname, type Href } from 'expo-router';
import { useCallback, useEffect, useRef } from 'react';

export type CrewRouteHref =
  | '/crew'
  | '/crew/tours'
  | '/crew/account'
  | '/staff-pos'
  | { pathname: '/crew/tours/[groupId]'; params: { groupId: string } };

const FALLBACK_UNLOCK_MS = 650;

let activeCrewLock: { target: string; scopeKey: string } | null = null;
let lastCrewPath = '';
let lastCrewScope = '';
let crewFallbackTimer: ReturnType<typeof setTimeout> | null = null;
let crewUnlockRaf: number | null = null;

function clearCrewTimers() {
  if (crewFallbackTimer !== null) {
    clearTimeout(crewFallbackTimer);
    crewFallbackTimer = null;
  }
  if (crewUnlockRaf !== null && typeof cancelAnimationFrame === 'function') {
    cancelAnimationFrame(crewUnlockRaf);
    crewUnlockRaf = null;
  }
}

export function releaseCrewNavigationLock() {
  clearCrewTimers();
  activeCrewLock = null;
}

function acquireCrewLock(target: string, scopeKey: string): boolean {
  if (activeCrewLock) {
    if (activeCrewLock.scopeKey !== scopeKey) {
      releaseCrewNavigationLock();
    } else {
      return false;
    }
  }
  activeCrewLock = { target, scopeKey };
  clearCrewTimers();
  crewFallbackTimer = setTimeout(() => {
    activeCrewLock = null;
    crewFallbackTimer = null;
  }, FALLBACK_UNLOCK_MS);
  return true;
}

export function useCrewNavigationLifecycle(scopeKey: string) {
  const pathname = usePathname();

  useEffect(() => {
    if (lastCrewPath && lastCrewPath !== pathname) {
      if (typeof requestAnimationFrame === 'function') {
        crewUnlockRaf = requestAnimationFrame(() => {
          crewUnlockRaf = null;
          releaseCrewNavigationLock();
        });
      } else {
        releaseCrewNavigationLock();
      }
    }
    lastCrewPath = pathname;
  }, [pathname]);

  useEffect(() => {
    if (lastCrewScope && lastCrewScope !== scopeKey) {
      releaseCrewNavigationLock();
    }
    lastCrewScope = scopeKey;
  }, [scopeKey]);

  useEffect(() => {
    return () => {
      releaseCrewNavigationLock();
    };
  }, []);
}

export function useCrewNavigation(scopeKey: string) {
  const pathname = usePathname();
  const pathnameRef = useRef(pathname);
  const scopeRef = useRef(scopeKey);

  useEffect(() => {
    pathnameRef.current = pathname;
  }, [pathname]);

  useEffect(() => {
    scopeRef.current = scopeKey;
  }, [scopeKey]);

  const navigate = useCallback((target: CrewRouteHref) => {
    const key = typeof target === 'string' ? target : `${target.pathname}:${target.params.groupId}`;
    if (typeof target === 'string' && pathnameRef.current === target) return false;
    if (!acquireCrewLock(key, scopeRef.current)) return false;
    router.navigate(target as Href);
    return true;
  }, []);

  const goBack = useCallback((fallback: '/crew' | '/crew/tours' = '/crew') => {
    if (!acquireCrewLock(`back:${fallback}`, scopeRef.current)) return false;
    if (router.canGoBack()) {
      router.back();
    } else if (pathnameRef.current !== fallback) {
      router.replace(fallback as Href);
    } else {
      releaseCrewNavigationLock();
      return false;
    }
    return true;
  }, []);

  return { pathname, navigate, goBack };
}
