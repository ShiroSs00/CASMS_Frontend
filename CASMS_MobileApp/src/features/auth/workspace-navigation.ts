import type { Href } from 'expo-router';
import { crewDestination } from '../crew/crew-access';
import { posDestination } from '../pos/pos-access';

export function isPassengerWorkspace(user: { roles: readonly string[] } | undefined) {
  return !!user?.roles.length && user.roles.every(role => role === 'PASSENGER');
}

export function workspaceDestination(user: Parameters<typeof posDestination>[0]): Href | null {
  if (isPassengerWorkspace(user)) return '/home';
  if (crewDestination(user)) return '/crew' as Href;
  if (posDestination(user)) return '/staff-pos';
  return null;
}

const passengerRoutes = new Set(['/home', '/account', '/itinerary', '/services', '/notifications', '/cruise',
  '/ship-explorer', '/select-voyage', '/passenger-services', '/passenger-activities', '/passenger-packages', '/passenger-qr',
  '/check-in', '/spending']);
const posRoutes = new Set(['/staff-pos', '/staff-pos/activities', '/staff-pos/requests', '/staff-pos/scanner',
  '/staff-pos/services', '/staff-pos/session', '/staff-pos/usage']);
const crewStaticRoutes = new Set(['/crew', '/crew/activities', '/crew/tours', '/crew/account']);
const crewGroupRoutePattern = /^\/crew\/tours\/[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const crewActivityRoutePattern = /^\/crew\/activities\/[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const routesWithBooking = ['/check-in', '/passenger-services', '/passenger-activities', '/passenger-packages', '/passenger-qr'] as const;
const bookingIdPattern = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

function isCrewRoute(path: string) {
  return (
    crewStaticRoutes.has(path) ||
    crewGroupRoutePattern.test(path) ||
    crewActivityRoutePattern.test(path)
  );
}

export function workspaceLink(path: unknown, bookingId?: unknown): Href | undefined {
  if (typeof path !== 'string') return;
  if (passengerRoutes.has(path) || posRoutes.has(path) || isCrewRoute(path)) {
    const route = routesWithBooking.find(value => value === path);
    if (route && typeof bookingId === 'string' && bookingIdPattern.test(bookingId)) {
      return { pathname: route, params: { bookingId } };
    }
    return path as Href;
  }
}

export function loginLink(status: string, path: string, bookingId?: unknown): Href {
  const target = workspaceLink(path, bookingId);
  return { pathname: '/login', params: {
    state: status === 'expired' ? 'expired' : 'default',
    ...(target && status === 'anonymous' ? { returnTo: path, ...(routesWithBooking.some(value => value === path)
      && typeof bookingId === 'string' && bookingIdPattern.test(bookingId) ? { bookingId } : {}) } : {}),
  } };
}

export function landingLink(user: Parameters<typeof posDestination>[0], path?: unknown, bookingId?: unknown): Href | null {
  const destination = workspaceDestination(user);
  const target = workspaceLink(path, bookingId);
  if (destination && target && typeof path === 'string') {
    if (destination === '/home' && passengerRoutes.has(path)) return target;
    if (String(destination) === '/crew') {
      if (isCrewRoute(path)) return target;
      if (posRoutes.has(path) && posDestination(user)) return target;
    }
    if (destination === '/staff-pos' && posRoutes.has(path)) return target;
  }
  return destination;
}
