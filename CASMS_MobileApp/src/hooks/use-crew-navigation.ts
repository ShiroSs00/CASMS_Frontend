import { router, usePathname, type Href } from 'expo-router';
import { useCallback, useEffect, useRef } from 'react';

export type CrewRouteHref =
  | '/crew'
  | '/crew/activities'
  | '/crew/tours'
  | '/crew/account'
  | '/staff-pos'
  | { pathname: '/crew/tours/[groupId]'; params: { groupId: string } }
  | { pathname: '/crew/activities/[activityId]'; params: { activityId: string } };

const SETTLE_UNLOCK_MS = 260;
const FALLBACK_UNLOCK_MS = 650;

let activeCrewLock: { target: string; scopeKey: string } | null = null;
let lastCrewPath = '';
let lastCrewScope = '';
let crewFallbackTimer: ReturnType<typeof setTimeout> | null = null;
let crewSettleTimer: ReturnType<typeof setTimeout> | null = null;

function clearCrewTimers() {
  if (crewFallbackTimer !== null) {
    clearTimeout(crewFallbackTimer);
    crewFallbackTimer = null;
  }
  if (crewSettleTimer !== null) {
    clearTimeout(crewSettleTimer);
    crewSettleTimer = null;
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

function resolveTargetPath(target: CrewRouteHref): string {
  if (typeof target === 'string') return target;
  if (target.pathname === '/crew/tours/[groupId]') {
    return `/crew/tours/${target.params.groupId}`;
  }
  return `/crew/activities/${target.params.activityId}`;
}

export function useCrewNavigationLifecycle(scopeKey: string) {
  const pathname = usePathname();

  useEffect(() => {
    if (lastCrewPath && lastCrewPath !== pathname) {
      if (crewSettleTimer !== null) clearTimeout(crewSettleTimer);
      crewSettleTimer = setTimeout(() => {
        crewSettleTimer = null;
        releaseCrewNavigationLock();
      }, SETTLE_UNLOCK_MS);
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
    const resolved = resolveTargetPath(target);
    if (pathnameRef.current === resolved) return false;
    if (!acquireCrewLock(resolved, scopeRef.current)) return false;
    router.navigate(target as Href);
    return true;
  }, []);

  const goBack = useCallback((fallback: '/crew' | '/crew/tours' | '/crew/activities' = '/crew') => {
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
